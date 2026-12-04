import { NextResponse } from "next/server";
import { getQuote, type CombinedQuote } from "@/lib/data/prices";
import {
  getAlpacaAccount,
  getAlpacaPositions,
  alpacaStatus,
} from "@/lib/data/alpaca";
import { parseMandate } from "@/lib/agent/mandate";
import { decideAll, type EnginePosition } from "@/lib/agent/engine";
import {
  appendDecisions,
  batchHash,
  buildBatch,
  exportBatch,
  getLastLoggedPrices,
  LOG_FILE,
  readLogFile,
  todayWib,
} from "@/lib/agent/log";
import { FEED_SYMBOLS, normalizeSymbol } from "@/lib/data/nav-feeds";

/**
 * GET /api/decide[?date=YYYY-MM-DD]
 *
 * Returns the stored decision log — every decision the agent has made,
 * newest first — plus today's batch hash (ready for onchain anchoring).
 * Used by components/DecisionLog.tsx to show the real journal instead of
 * the labelled examples. An empty log is a normal state (no decisions
 * yet), not an error: it returns an empty array + a clear message, never
 * a 500. `?date=` narrows the response to a single day's batch.
 */
export async function GET(req: Request) {
  const dateParam = new URL(req.url).searchParams.get("date");
  const log = await readLogFile();
  const dates = Object.keys(log.batches).sort().reverse();

  if (dateParam) {
    const batch = log.batches[dateParam] ?? null;
    if (!batch) {
      return NextResponse.json({
        date: dateParam,
        decisions: [],
        count: 0,
        batchHash: null,
        message: `No decisions recorded on ${dateParam}.`,
      });
    }
    return NextResponse.json({
      date: dateParam,
      decisions: [...batch.decisions].reverse(),
      count: batch.decisions.length,
      batchHash: batchHash(batch),
      mandate: batch.mandate,
    });
  }

  const today = todayWib();
  const todayBatch = await exportBatch(today);
  const decisions = dates
    .flatMap((d) => log.batches[d].decisions)
    .reverse();
  return NextResponse.json({
    date: today,
    decisions,
    totalDecisions: decisions.length,
    decisionsToday: todayBatch ? todayBatch.decisions.length : 0,
    batchHash: todayBatch ? batchHash(todayBatch) : null,
    dates,
    file: LOG_FILE,
    message:
      decisions.length === 0
        ? "No decisions recorded yet. Send a mandate via POST /api/decide — the agent's first decision will be recorded here."
        : undefined,
  });
}

/**
 * POST /api/decide
 * Body: { "mandate": "...", "symbols": ["NVDAc", "AAPLc"]? }
 *
 * 1. Parse the mandate (keyword parser, no LLM).
 * 2. Fetch live prices (Chainlink NAV + Tokenized Stocks API + Alpaca/Finnhub
 *    when configured) for the mandate's allowed symbols.
 * 3. Run the deterministic engine (positions from Alpaca paper when
 *    available, otherwise empty — stated in the response).
 * 4. Append every decision to the decision log (locally
 *    `data/decisions.json`; on Vercel `os.tmpdir()/paper-trader-agent/
 *    decisions.json`, ephemeral per function instance). A failed write
 *    never fails the request: the decisions + batch hash are still
 *    returned from the in-memory batch, with `logged.persisted: false`
 *    and a note saying so.
 * 5. Return the decisions + log batch hash (ready for onchain anchoring).
 *
 * Missing API keys never cause a 500: Alpaca/Finnhub are reported as
 * unavailable and the engine decides from Chainlink NAV alone.
 * This route never places a real order — decisions are paper-only.
 */
export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Body must be valid JSON: { \"mandate\": \"...\", \"symbols\": [...]? }" },
      { status: 400 },
    );
  }
  const mandateRaw = (body as { mandate?: unknown })?.mandate;
  if (typeof mandateRaw !== "string" || mandateRaw.trim().length === 0) {
    return NextResponse.json(
      {
        error: "Field \"mandate\" (non-empty string) is required.",
        example: {
          mandate:
            "conservative, max 20% per position, only mega-cap tech",
          symbols: ["NVDAc", "AAPLc"],
        },
      },
      { status: 400 },
    );
  }

  const parsed = parseMandate(mandateRaw);

  // Symbols: explicit list wins, otherwise the mandate's allowed symbols.
  const requested = (body as { symbols?: unknown })?.symbols;
  let symbols = parsed.allowedSymbols;
  if (Array.isArray(requested) && requested.length > 0) {
    const normalized = requested
      .map((s) => (typeof s === "string" ? normalizeSymbol(s) : null))
      .filter((s): s is NonNullable<typeof s> => s !== null);
    if (normalized.length > 0) symbols = normalized;
  }
  // Respect the mandate's exclusions even for an explicit list.
  symbols = symbols.filter((s) => !parsed.excludedSymbols.includes(s));
  if (symbols.length === 0) {
    return NextResponse.json(
      {
        error:
          "No symbols left to decide: every symbol is excluded by the ban rules in the mandate.",
        mandate: parsed,
      },
      { status: 400 },
    );
  }

  // Live prices (each quote is self-contained; a failed feed yields a
  // HOLD with the reason, not a failed request).
  const quotes: CombinedQuote[] = [];
  for (const symbol of symbols) {
    try {
      quotes.push(await getQuote(symbol));
    } catch (e) {
      quotes.push({
        symbol,
        underlying: symbol.replace(/c$/, ""),
        tokenAddress: null,
        price: null,
        primarySource: "unavailable",
        nav: null,
        apiNavPrice: null,
        apiNavUpdatedAt: null,
        alpaca: {
          available: false,
          price: null,
          reason: "not attempted — quote failed",
          source: "Alpaca paper",
        },
        finnhub: {
          available: false,
          price: null,
          reason: "not attempted — quote failed",
          source: "Finnhub",
        },
        sources: [],
        timestamp: new Date().toISOString(),
      });
      // Keep the failure visible in the decision reason via the log.
      console.error(
        `[decide] getQuote(${symbol}) failed:`,
        e instanceof Error ? e.message : String(e),
      );
    }
  }

  // Paper positions + portfolio value from Alpaca (when configured).
  const alpaca = alpacaStatus();
  let positions: EnginePosition[] = [];
  let portfolioValueUsd: number | null = null;
  let positionsNote = alpaca.available
    ? "Positions read from Alpaca paper."
    : alpaca.reason;
  if (alpaca.available) {
    const [posRes, accRes] = await Promise.all([
      getAlpacaPositions(),
      getAlpacaAccount(),
    ]);
    if (posRes.available) {
      positions = posRes.positions.map((p) => ({
        symbol: p.symbol,
        qty: p.qty,
        avgEntryPrice: p.avgEntryPrice,
        marketValue: p.marketValue,
      }));
    } else {
      positionsNote = posRes.reason;
    }
    if (accRes.available) {
      portfolioValueUsd = accRes.account.portfolioValue;
    }
  }

  const lastLoggedNav = await getLastLoggedPrices();
  const decisions = decideAll({
    quotes,
    positions,
    portfolioValueUsd,
    mandate: parsed,
    lastLoggedNav,
  });

  // appendDecisions guards its own writes, so this should not throw —
  // but a decision must never 500. If it ever does, fall back to the
  // in-memory batch hash.
  let logged: Awaited<ReturnType<typeof appendDecisions>>;
  try {
    logged = await appendDecisions(decisions, mandateRaw);
  } catch (e) {
    console.error(
      "[decide] appendDecisions failed:",
      e instanceof Error ? e.message : String(e),
    );
    const fallbackBatch = buildBatch(decisions, mandateRaw);
    logged = {
      date: todayWib(),
      countToday: fallbackBatch.decisions.length,
      hash: batchHash(fallbackBatch),
      persisted: false,
      file: LOG_FILE,
    };
  }

  return NextResponse.json({
    mandate: parsed,
    decisions,
    alpaca: {
      available: alpaca.available,
      positions: positions.length,
      portfolioValueUsd,
      note: positionsNote,
    },
    logged: {
      date: logged.date,
      decisionsToday: logged.countToday,
      batchHash: logged.hash,
      file: logged.file,
      persisted: logged.persisted,
      persistenceNote: logged.persisted
        ? undefined
        : "Decision log could not be written (read-only filesystem on this host?) — these decisions are returned in this response only and were NOT persisted.",
    },
    symbolsRequested: symbols,
    supportedSymbols: [...FEED_SYMBOLS],
    disclaimer:
      "Paper trading — virtual money. Not investment advice. Decisions are recorded in the decision log and the batch hash is ready to anchor to Base Sepolia.",
    timestamp: new Date().toISOString(),
  });
}

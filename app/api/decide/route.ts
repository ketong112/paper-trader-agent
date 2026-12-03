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
  exportBatch,
  getLastLoggedPrices,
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
        message: `Belum ada keputusan tercatat pada ${dateParam}.`,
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
    file: "data/decisions.json",
    message:
      decisions.length === 0
        ? "Belum ada keputusan tercatat. Kirim mandat lewat POST /api/decide — keputusan pertama agen akan tercatat di sini."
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
 * 4. Append every decision to the local decision log (data/decisions.json).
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
      { error: "Body harus JSON yang valid: { \"mandate\": \"...\", \"symbols\": [...]? }" },
      { status: 400 },
    );
  }
  const mandateRaw = (body as { mandate?: unknown })?.mandate;
  if (typeof mandateRaw !== "string" || mandateRaw.trim().length === 0) {
    return NextResponse.json(
      {
        error: "Field \"mandate\" (string, tidak kosong) wajib diisi.",
        example: {
          mandate:
            "konservatif, maks 20% per posisi, hanya mega-cap tech",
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
          "Tidak ada simbol yang bisa diputuskan: semua simbol dikecualikan oleh aturan larangan di mandat.",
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
          reason: "tidak dicoba — quote gagal",
          source: "Alpaca paper",
        },
        finnhub: {
          available: false,
          price: null,
          reason: "tidak dicoba — quote gagal",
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
    ? "Posisi dibaca dari Alpaca paper."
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

  const logged = await appendDecisions(decisions, mandateRaw);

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
      date: todayWib(),
      decisionsToday: logged.countToday,
      batchHash: logged.hash,
      file: "data/decisions.json",
    },
    symbolsRequested: symbols,
    supportedSymbols: [...FEED_SYMBOLS],
    disclaimer:
      "Paper trading — uang virtual. Bukan nasihat investasi. Keputusan dicatat di decision-log dan hash batch-nya siap di-anchor ke Base Sepolia.",
    timestamp: new Date().toISOString(),
  });
}

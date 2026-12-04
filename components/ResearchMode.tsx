"use client";

import { useState } from "react";
import { formatUsd, KNOWN_TICKERS, type Quote } from "./types";

/**
 * ResearchMode — research mode (mode B from the study).
 *
 * The user asks a natural-language question ("Is NVDA overvalued right now?").
 * We detect a ticker in the question, fetch its data from `/api/quote` (plus
 * token info from the Tokenized Stocks API via the same route when the
 * backend provides it), and render a sourced research brief.
 *
 * HARD RULE: never invent numbers. Any field the API does not return is
 * rendered as "data not available". Valuation judgement is phrased as
 * "cannot be judged from this data" when the underlying data is missing —
 * a price alone cannot say whether a stock is overvalued.
 */

const EXAMPLE_QUESTIONS = [
  "Is NVDA overvalued right now?",
  "Is AAPL safe to hold long-term?",
  "Is TSLA up or down today?",
] as const;

function detectTicker(question: string): string | null {
  const upper = ` ${question.toUpperCase().replace(/[^A-Z0-9 ]/g, " ")} `;
  for (const ticker of KNOWN_TICKERS) {
    if (upper.includes(` ${ticker} `)) return ticker;
  }
  return null;
}

export default function ResearchMode() {
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [askedQuestion, setAskedQuestion] = useState("");
  const [askedTicker, setAskedTicker] = useState<string | null>(null);

  async function handleAsk(event: React.FormEvent) {
    event.preventDefault();
    const q = question.trim();
    if (!q || busy) return;
    const ticker = detectTicker(q);
    setBusy(true);
    setError("");
    setQuote(null);
    setAskedQuestion(q);
    setAskedTicker(ticker);

    if (!ticker) {
      setError(
        "No stock ticker was recognised in your question. Mention the ticker, for example NVDA, AAPL, TSLA, or MSFT.",
      );
      setBusy(false);
      return;
    }

    try {
      const res = await fetch(`/api/quote?symbol=${encodeURIComponent(ticker)}`);
      const text = await res.text();
      let data: unknown = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = null;
      }
      if (!res.ok) {
        const msg =
          data && typeof data === "object" && "error" in data && typeof (data as { error: unknown }).error === "string"
            ? (data as { error: string }).error
            : `Server responded ${res.status} ${res.statusText}`;
        throw new Error(msg);
      }
      if (!data || typeof data !== "object") throw new Error("Empty quote response or unreadable.");
      const d = data as Record<string, unknown>;
      // CombinedQuote shape from /api/quote: { symbol, underlying,
      // tokenAddress, price, primarySource, nav: { price, source,
      // updatedAt, stale } | null, apiNavPrice, sources[], timestamp }.
      const price = typeof d.price === "number" ? d.price : null;
      const navObj =
        d.nav && typeof d.nav === "object" ? (d.nav as Record<string, unknown>) : null;
      const navPrice =
        navObj && typeof navObj.price === "number"
          ? navObj.price
          : typeof d.apiNavPrice === "number"
            ? d.apiNavPrice
            : null;
      const sources = Array.isArray(d.sources)
        ? (d.sources as unknown[]).filter((s): s is string => typeof s === "string")
        : [];
      setQuote({
        symbol: typeof d.symbol === "string" ? d.symbol : ticker,
        price,
        source:
          typeof d.primarySource === "string"
            ? d.primarySource
            : typeof d.source === "string"
              ? d.source
              : null,
        tokenAddress: typeof d.tokenAddress === "string" ? d.tokenAddress : null,
        tokenSymbol: typeof d.symbol === "string" ? d.symbol : null,
        navPrice,
        multiplier: null,
        navSource:
          navObj && typeof navObj.source === "string" ? navObj.source : null,
        navUpdatedAt:
          navObj && typeof navObj.updatedAt === "string" ? navObj.updatedAt : null,
        navStale: navObj && typeof navObj.stale === "boolean" ? navObj.stale : null,
        allSources: sources,
        raw: data,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to fetch data.";
      setError(
        `Data for ${ticker} could not be fetched: ${message} Try again in a few moments, or ask about another stock.`,
      );
    } finally {
      setBusy(false);
    }
  }

  const hasAnyPrice = quote !== null && (quote.price !== null || quote.navPrice !== null);

  return (
    <section
      aria-labelledby="research-heading"
      className="flex flex-col gap-4 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
    >
      <div>
        <h2 id="research-heading" className="text-xl font-semibold">
          Research mode
        </h2>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Ask anything about tokenized stocks in everyday language. The agent answers with a sourced research brief
          from price data and the Tokenized Stocks API — no invented numbers.
        </p>
      </div>

      <form onSubmit={handleAsk} className="flex flex-col gap-3">
        <label htmlFor="research-input" className="sr-only">
          Research question
        </label>
        <input
          id="research-input"
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          disabled={busy}
          placeholder="Example: Is NVDA overvalued right now?"
          className="w-full rounded-lg border border-zinc-300 bg-transparent px-3 py-2.5 text-sm outline-none placeholder:text-zinc-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 disabled:opacity-60 dark:border-zinc-700"
        />
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Try asking:</span>
          {EXAMPLE_QUESTIONS.map((ex) => (
            <button
              key={ex}
              type="button"
              disabled={busy}
              onClick={() => setQuestion(ex)}
              className="rounded-full border border-zinc-300 px-3 py-1 text-xs font-medium hover:border-blue-600 hover:text-blue-700 disabled:opacity-50 dark:border-zinc-700 dark:hover:border-blue-400 dark:hover:text-blue-300"
            >
              {ex}
            </button>
          ))}
        </div>
        <button
          type="submit"
          disabled={busy || question.trim().length === 0}
          className="w-full rounded-full bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-zinc-300 disabled:text-zinc-500 sm:w-fit dark:disabled:bg-zinc-800"
        >
          {busy ? "Searching for data…" : "Ask the agent"}
        </button>
      </form>

      {busy && (
        <p role="status" className="text-sm text-zinc-600 dark:text-zinc-400">
          Fetching prices and token info…
        </p>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
          {error}
        </div>
      )}

      {quote && (
        <article className="flex flex-col gap-3 rounded-lg border border-blue-200 bg-blue-50/50 px-4 py-3 dark:border-blue-900 dark:bg-blue-950/30">
          <h3 className="text-sm font-semibold">
            Research brief: {quote.symbol}
            {askedTicker ? ` — “${askedQuestion}”` : ""}
          </h3>

          <dl className="flex flex-col gap-2 text-sm">
            <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
              <dt className="shrink-0 font-medium text-zinc-500 sm:w-44 dark:text-zinc-400">Stock price</dt>
              <dd>
                {quote.price !== null && quote.price !== undefined
                  ? formatUsd(quote.price)
                  : "data not available"}
                {quote.source ? ` · sumber: ${quote.source}` : ""}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
              <dt className="shrink-0 font-medium text-zinc-500 sm:w-44 dark:text-zinc-400">
                Token NAV price (Chainlink)
              </dt>
              <dd>
                {quote.navPrice !== null && quote.navPrice !== undefined
                  ? formatUsd(quote.navPrice)
                  : "data not available"}
                {quote.navSource ? ` · ${quote.navSource}` : ""}
                {quote.navStale === true ? " · warning: NAV feed is stale" : ""}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
              <dt className="shrink-0 font-medium text-zinc-500 sm:w-44 dark:text-zinc-400">Token on Base</dt>
              <dd>
                {quote.tokenSymbol ?? "data not available"}
                {quote.tokenAddress ? (
                  <>
                    {" · "}
                    <a
                      href={`https://basescan.org/token/${quote.tokenAddress}`}
                      target="_blank"
                      rel="noreferrer"
                      className="break-all text-blue-700 underline dark:text-blue-300"
                    >
                      {quote.tokenAddress} ↗
                    </a>
                  </>
                ) : (
                  ""
                )}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
              <dt className="shrink-0 font-medium text-zinc-500 sm:w-44 dark:text-zinc-400">Data sources</dt>
              <dd>
                {quote.allSources && quote.allSources.length > 0
                  ? quote.allSources.join(", ")
                  : "data not available"}
              </dd>
            </div>
          </dl>

          <div className="border-t border-blue-200 pt-3 text-sm dark:border-blue-900">
            <h4 className="font-semibold">Agent assessment</h4>
            {hasAnyPrice ? (
              <p className="mt-1 text-zinc-700 dark:text-zinc-300">
                The current price of {quote.symbol} is{" "}
                {formatUsd(quote.navPrice ?? quote.price)} (token NAV / stock price). From the price alone{" "}
                <strong>cannot be judged</strong> whether this stock is overvalued or undervalued — that judgement
                needs valuation data (e.g. P/E, earnings growth) and peer comparisons, which are currently{" "}
                <strong>data not available</strong> in this brief. What can be said: the price above is
                the latest mark-to-market from the listed sources.
              </p>
            ) : (
              <p className="mt-1 text-zinc-700 dark:text-zinc-300">
                Price data for {quote.symbol} is not available right now, so the agent cannot give any assessment.
                No numbers are invented in this brief.
              </p>
            )}
            <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-400">
              This research brief is not investment advice. Paper trading only — virtual money.
            </p>
          </div>
        </article>
      )}
    </section>
  );
}

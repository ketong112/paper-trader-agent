"use client";

import { useEffect, useState } from "react";
import { formatUsd, type Decision } from "./types";

/**
 * DecisionLog — the agent's decision journal.
 *
 * Tries `GET /api/decide` first. If that returns no usable decisions (or
 * fails — e.g. the API worker hasn't deployed it yet), it falls back to
 * clearly-labelled static example decisions so a judge can still see the
 * journal's shape. Example rows are never presented as real decisions.
 *
 * Every row expands to show the price at decision time, the reason, the
 * sources, and the onchain anchor (Base Sepolia) when present.
 */

const SAMPLE_DECISIONS: Decision[] = [
  {
    id: "sample-1",
    timestamp: "2026-12-03T10:15:00+07:00",
    action: "BUY",
    symbol: "NVDAc",
    qty: 10,
    price: 172.5,
    priceSource: "sample — Chainlink NAV (mainnet) at decision time",
    reason:
      "Conservative mandate: NVDA mega-cap tech, price down 3.2% from yesterday's close but the 30-day trend is still up. A 10-share position = 18% of the portfolio, still under the 20% per-position limit.",
    sources: ["Alpaca quote", "Chainlink NAV NVDAc", "Tokenized Stocks API"],
    result: "Sample price now $180.00 (+4.3% since the decision).",
    anchorTx: null,
    sample: true,
  },
  {
    id: "sample-2",
    timestamp: "2026-12-03T09:40:00+07:00",
    action: "HOLD",
    symbol: "AAPLc",
    qty: 8,
    price: 248.0,
    priceSource: "sample — Alpaca quote at decision time",
    reason:
      "No new catalyst; the price moved flat within 2% over the last week. Conservative mandate: hold, don't add to the position before earnings.",
    sources: ["Alpaca quote", "Finnhub news"],
    result: "Sample price now $250.00 (+0.8% since the decision).",
    anchorTx: null,
    sample: true,
  },
  {
    id: "sample-3",
    timestamp: "2026-12-02T16:05:00+07:00",
    action: "SELL",
    symbol: "MSFTc",
    qty: 5,
    price: 505.0,
    priceSource: "sample — Chainlink NAV (mainnet) at decision time",
    reason:
      "Price rose 5.1% above the buy price and hit the one-stock mandate's sell target. Sold 5 shares to lock in the paper profit; the rest of the position is still held.",
    sources: ["Chainlink NAV MSFTc", "Alpaca quote"],
    result: "Sold at the sample price of $505.00. This decision is a sample — not a real sale.",
    anchorTx: null,
    sample: true,
  },
];

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function actionStyle(action: Decision["action"]): string {
  switch (action) {
    case "BUY":
      return "bg-emerald-600 text-white";
    case "SELL":
      return "bg-red-600 text-white";
    case "HOLD":
    default:
      return "bg-zinc-500 text-white";
  }
}

function normalizeDecisions(data: unknown): Decision[] | null {
  const raw: unknown[] | null = Array.isArray(data)
    ? data
    : data && typeof data === "object" && Array.isArray((data as Record<string, unknown>).decisions)
      ? ((data as Record<string, unknown>).decisions as unknown[])
      : data && typeof data === "object" && Array.isArray((data as Record<string, unknown>).log)
        ? ((data as Record<string, unknown>).log as unknown[])
        : null;
  if (!raw) return null;
  // Map both the UI Decision shape and the LoggedDecision shape from
  // lib/agent/log.ts (price: { value, currency, source } | null).
  return raw
    .filter(
      (item): item is Record<string, unknown> =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as Record<string, unknown>).action === "string" &&
        typeof (item as Record<string, unknown>).symbol === "string",
    )
    .map((item, i) => {
      const priceObj =
        item.price && typeof item.price === "object" ? (item.price as Record<string, unknown>) : null;
      const price =
        typeof item.price === "number"
          ? item.price
          : priceObj && typeof priceObj.value === "number"
            ? priceObj.value
            : typeof item.nav === "number"
              ? item.nav
              : null;
      const priceSource =
        priceObj && typeof priceObj.source === "string"
          ? priceObj.source
          : typeof item.priceSource === "string"
            ? item.priceSource
            : null;
      const sources = Array.isArray(item.sources)
        ? (item.sources as unknown[]).filter((s): s is string => typeof s === "string")
        : [];
      return {
        id:
          typeof item.id === "string"
            ? item.id
            : `${typeof item.timestamp === "string" ? item.timestamp : "log"}-${item.symbol}-${i}`,
        timestamp: typeof item.timestamp === "string" ? item.timestamp : new Date().toISOString(),
        action: item.action as Decision["action"],
        symbol: item.symbol as string,
        qty: typeof item.qty === "number" ? item.qty : null,
        price,
        priceSource,
        reason: typeof item.reason === "string" ? item.reason : "data not available",
        sources,
        anchorTx: typeof item.anchorTx === "string" ? item.anchorTx : null,
      } satisfies Decision;
    });
}

export default function DecisionLog() {
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [loading, setLoading] = useState(true);
  const [usingSample, setUsingSample] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await fetch("/api/decide");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data: unknown = await res.json();
        const list = normalizeDecisions(data);
        if (!cancelled && list && list.length > 0) {
          setDecisions(list);
          setUsingSample(false);
        } else if (!cancelled) {
          setDecisions(SAMPLE_DECISIONS);
          setUsingSample(true);
        }
      } catch {
        if (!cancelled) {
          setDecisions(SAMPLE_DECISIONS);
          setUsingSample(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section
      aria-labelledby="decision-log-heading"
      className="flex flex-col gap-4 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
    >
      <div>
        <h2 id="decision-log-heading" className="text-xl font-semibold">
          Decision journal
        </h2>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Every agent decision: the price when the decision was made, the reason, and the sources. Decisions are anchored onchain on
          Base Sepolia (daily batch hash).
        </p>
        {usingSample && !loading && (
          <p className="mt-2 text-xs">
            <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800 dark:bg-amber-900 dark:text-amber-200">
              sample
            </span>{" "}
            <span className="text-zinc-600 dark:text-zinc-400">
              Showing sample decisions — the journal API has not returned data yet. Not real decisions.
            </span>
          </p>
        )}
      </div>

      {loading && (
        <p role="status" className="text-sm text-zinc-600 dark:text-zinc-400">
          Loading the decision journal…
        </p>
      )}

      {!loading && decisions.length === 0 && (
        <p className="rounded-lg border border-dashed border-zinc-300 px-4 py-3 text-sm text-zinc-600 dark:border-zinc-700 dark:text-zinc-400">
          No decisions yet. Send a mandate above — the agent's first decision will be recorded here.
        </p>
      )}

      {!loading && decisions.length > 0 && (
        <ul className="flex flex-col gap-2">
          {decisions.map((d) => {
            const open = openId === d.id;
            return (
              <li key={d.id} className="overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setOpenId(open ? null : d.id)}
                  aria-expanded={open}
                  className="flex w-full flex-wrap items-center gap-2 px-4 py-3 text-left hover:bg-zinc-50 sm:flex-nowrap dark:hover:bg-zinc-800/60"
                >
                  <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${actionStyle(d.action)}`}>
                    {d.action}
                  </span>
                  <span className="font-semibold">{d.symbol}</span>
                  {typeof d.qty === "number" && (
                    <span className="text-sm text-zinc-500 dark:text-zinc-400">× {d.qty}</span>
                  )}
                  <span className="ml-auto text-xs text-zinc-500 dark:text-zinc-400">
                    {formatTimestamp(d.timestamp)}
                  </span>
                  <span aria-hidden="true" className="text-xs text-zinc-400">
                    {open ? "▲" : "▼"}
                  </span>
                </button>

                {open && (
                  <div className="flex flex-col gap-3 border-t border-zinc-200 bg-zinc-50 px-4 py-3 text-sm dark:border-zinc-800 dark:bg-zinc-800/40">
                    {d.sample && (
                      <p className="text-xs">
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800 dark:bg-amber-900 dark:text-amber-200">
                          sample
                        </span>{" "}
                        <span className="text-zinc-600 dark:text-zinc-400">
                          Sample decision — the price and reason below are illustrations, not a real decision.
                        </span>
                      </p>
                    )}
                    <dl className="flex flex-col gap-2">
                      <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
                        <dt className="shrink-0 font-medium text-zinc-500 sm:w-40 dark:text-zinc-400">
                          Price at decision time
                        </dt>
                        <dd>
                          {typeof d.price === "number" ? formatUsd(d.price) : "data not available"}
                          {d.priceSource ? ` · ${d.priceSource}` : ""}
                        </dd>
                      </div>
                      <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
                        <dt className="shrink-0 font-medium text-zinc-500 sm:w-40 dark:text-zinc-400">Reason</dt>
                        <dd>{d.reason}</dd>
                      </div>
                      <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
                        <dt className="shrink-0 font-medium text-zinc-500 sm:w-40 dark:text-zinc-400">Sources</dt>
                        <dd>
                          {d.sources && d.sources.length > 0 ? d.sources.join(", ") : "data not available"}
                        </dd>
                      </div>
                      {d.result && (
                        <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
                          <dt className="shrink-0 font-medium text-zinc-500 sm:w-40 dark:text-zinc-400">Outcome</dt>
                          <dd>{d.result}</dd>
                        </div>
                      )}
                      <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
                        <dt className="shrink-0 font-medium text-zinc-500 sm:w-40 dark:text-zinc-400">
                          Anchor onchain
                        </dt>
                        <dd>
                          {d.anchorTx ? (
                            <a
                              href={`https://sepolia.basescan.org/tx/${d.anchorTx}`}
                              target="_blank"
                              rel="noreferrer"
                              className="break-all text-blue-700 underline dark:text-blue-300"
                            >
                              {d.anchorTx} ↗
                            </a>
                          ) : (
                            "Not anchored yet (daily Base Sepolia anchor batch)."
                          )}
                        </dd>
                      </div>
                    </dl>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

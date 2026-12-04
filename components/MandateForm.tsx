"use client";

import { useState } from "react";
import type { Decision } from "./types";

/**
 * MandateForm — the agent's front door.
 *
 * The user writes an investing mandate in everyday language. On submit we
 * POST to `/api/mandate` (parse the mandate into structured rules) and then
 * POST to `/api/decide` (first decision under that mandate), and show the
 * result — or a clear error when the API isn't ready / keys are missing /
 * prices can't be fetched.
 *
 * The API routes are owned by another worker; this component reads their
 * responses defensively and never invents numbers.
 */

const EXAMPLE_MANDATES = [
  {
    label: "Conservative",
    text: "Conservative: only mega-cap tech stocks (NVDA, AAPL, MSFT, GOOGL). Max 20% of the portfolio per position. Don't buy stocks down more than 5% in a week. Protect capital first, don't chase returns.",
  },
  {
    label: "Aggressive",
    text: "Aggressive: focus on tech stocks with rising momentum (NVDA, TSLA, AMD, AVGO). Up to 40% per position. Buy when the price breaks above the 30-day high, sell quickly if it falls 8% from the buy price.",
  },
  {
    label: "One stock",
    text: "Only NVDA. Buy when the price is down 3% or more from yesterday's close, sell when it rises 5% above the buy price. Max 10 shares per trade. Don't touch any other stock, for any reason.",
  },
] as const;

type Status = "idle" | "parsing" | "deciding" | "done" | "error";

function prettyValue(value: unknown): string {
  if (value === null || value === undefined) return "data not available";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (Array.isArray(value)) {
    return value.length === 0 ? "—" : value.map((v) => prettyValue(v)).join(", ");
  }
  return JSON.stringify(value);
}

/** Render an unknown JSON object as a readable definition list. */
function ObjectView({ data }: { data: Record<string, unknown> }) {
  const entries = Object.entries(data);
  if (entries.length === 0) return <p className="text-sm">Empty response.</p>;
  return (
    <dl className="flex flex-col gap-2 text-sm">
      {entries.map(([key, value]) => (
        <div key={key} className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
          <dt className="shrink-0 font-medium text-zinc-500 capitalize sm:w-40 dark:text-zinc-400">
            {key.replace(/([A-Z])/g, " $1").replace(/_/g, " ")}
          </dt>
          <dd className="min-w-0 break-words">{prettyValue(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function errorHint(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("api key") || lower.includes("api_key") || lower.includes("unauthorized") || lower.includes("401")) {
    return "The API key (Alpaca / Finnhub) is probably not set on the server yet. Add it to .env.local first, then try again.";
  }
  if (lower.includes("fetch") || lower.includes("network") || lower.includes("failed to fetch")) {
    return "Could not reach the server. Check your connection, then try again.";
  }
  if (lower.includes("price") || lower.includes("quote") || lower.includes("nav")) {
    return "Prices could not be fetched from the data sources. Try again in a few moments.";
  }
  return "";
}

export default function MandateForm() {
  const [mandate, setMandate] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [parsed, setParsed] = useState<Record<string, unknown> | null>(null);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [rawDecision, setRawDecision] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState("");

  const busy = status === "parsing" || status === "deciding";

  async function postJson(path: string, body: unknown) {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { raw: text };
    }
    if (!res.ok) {
      const msg =
        (data && typeof data === "object" && "error" in data && typeof (data as { error: unknown }).error === "string"
          ? (data as { error: string }).error
          : null) ?? `Server responded ${res.status} ${res.statusText}`;
      throw new Error(msg);
    }
    return data;
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const text = mandate.trim();
    if (!text || busy) return;
    setError("");
    setParsed(null);
    setDecisions([]);
    setRawDecision(null);

    try {
      setStatus("parsing");
      const mandateRes = await postJson("/api/mandate", { mandate: text });
      if (mandateRes && typeof mandateRes === "object") {
        const m = mandateRes as Record<string, unknown>;
        // Accept either { mandate: {...} } or the structured object itself.
        const inner = m.mandate && typeof m.mandate === "object" ? (m.mandate as Record<string, unknown>) : m;
        setParsed(inner);
      }

      setStatus("deciding");
      const decideRes = await postJson("/api/decide", { mandate: text });
      if (decideRes && typeof decideRes === "object") {
        const d = decideRes as Record<string, unknown>;
        // The API returns { mandate, decisions: [...] } — map each engine
        // decision ({ action, symbol, qty, price, nav, reason, sources,
        // confidence, timestamp }) to the UI Decision shape.
        const list = Array.isArray(d.decisions) ? d.decisions : null;
        if (list) {
          const mapped: Decision[] = (list as Record<string, unknown>[])
            .filter(
              (item): item is Record<string, unknown> =>
                typeof item === "object" &&
                item !== null &&
                typeof item.action === "string" &&
                typeof item.symbol === "string",
            )
            .map((item, i) => {
              const sources = Array.isArray(item.sources)
                ? (item.sources as unknown[]).filter((s): s is string => typeof s === "string")
                : [];
              const price =
                typeof item.price === "number"
                  ? item.price
                  : typeof item.nav === "number"
                    ? item.nav
                    : null;
              const priceSource =
                sources.find((s) => /nav|chainlink/i.test(s)) ?? sources[0] ?? null;
              return {
                id: `${typeof item.timestamp === "string" ? item.timestamp : "now"}-${item.symbol}-${i}`,
                timestamp:
                  typeof item.timestamp === "string" ? item.timestamp : new Date().toISOString(),
                action: item.action as Decision["action"],
                symbol: item.symbol as string,
                qty: typeof item.qty === "number" ? item.qty : null,
                price,
                priceSource,
                reason: typeof item.reason === "string" ? item.reason : "data not available",
                sources,
              } satisfies Decision;
            });
          setDecisions(mapped);
          if (mapped.length === 0) setRawDecision(d);
        } else if (typeof d.action === "string" && typeof d.symbol === "string") {
          // Single-decision shape (defensive fallback).
          setDecisions([
            {
              id: `single-${d.symbol}`,
              timestamp: new Date().toISOString(),
              action: d.action as Decision["action"],
              symbol: d.symbol as string,
              qty: typeof d.qty === "number" ? d.qty : null,
              price: typeof d.price === "number" ? d.price : null,
              priceSource: null,
              reason: typeof d.reason === "string" ? d.reason : "data not available",
              sources: Array.isArray(d.sources)
                ? (d.sources as unknown[]).filter((s): s is string => typeof s === "string")
                : [],
            },
          ]);
        } else {
          setRawDecision(d);
        }
      }
      setStatus("done");
    } catch (err) {
      const message = err instanceof Error ? err.message : "An unknown error occurred.";
      setError(message);
      setStatus("error");
    }
  }

  return (
    <section
      aria-labelledby="mandate-heading"
      className="flex flex-col gap-4 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
    >
      <div>
        <h2 id="mandate-heading" className="text-xl font-semibold">
          Your mandate
        </h2>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Write your investing strategy in everyday language. The agent will research tokenized stocks on Base
          and execute <strong>paper trades</strong> (virtual money) following this mandate.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <label htmlFor="mandate-input" className="sr-only">
          Investing mandate
        </label>
        <textarea
          id="mandate-input"
          value={mandate}
          onChange={(e) => setMandate(e.target.value)}
          disabled={busy}
          rows={4}
          placeholder="Example: conservative, only mega-cap tech, max 20% per position…"
          className="min-h-28 w-full rounded-lg border border-zinc-300 bg-transparent p-3 text-sm outline-none placeholder:text-zinc-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 disabled:opacity-60 dark:border-zinc-700"
        />

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Ready-made examples:</span>
          {EXAMPLE_MANDATES.map((ex) => (
            <button
              key={ex.label}
              type="button"
              disabled={busy}
              onClick={() => setMandate(ex.text)}
              className="rounded-full border border-zinc-300 px-3 py-1 text-xs font-medium hover:border-blue-600 hover:text-blue-700 disabled:opacity-50 dark:border-zinc-700 dark:hover:border-blue-400 dark:hover:text-blue-300"
            >
              {ex.label}
            </button>
          ))}
        </div>

        <button
          type="submit"
          disabled={busy || mandate.trim().length === 0}
          className="w-full rounded-full bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-zinc-300 disabled:text-zinc-500 sm:w-fit dark:disabled:bg-zinc-800"
        >
          {status === "parsing"
            ? "Reading your mandate…"
            : status === "deciding"
              ? "The agent is deciding…"
              : "Send mandate to agent"}
        </button>
      </form>

      {busy && (
        <p role="status" className="text-sm text-zinc-600 dark:text-zinc-400">
          {status === "parsing"
            ? "The agent is reading your mandate and turning it into trading rules…"
            : "The agent is checking prices and preparing the first decision…"}
        </p>
      )}

      {status === "error" && error && (
        <div role="alert" className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
          <p className="font-semibold">Failed to process the mandate.</p>
          <p className="mt-1 break-words">{error}</p>
          {errorHint(error) && <p className="mt-2">{errorHint(error)}</p>}
          <p className="mt-2 text-xs opacity-80">
            Meanwhile, you can still see the sample portfolio and decision journal below.
          </p>
        </div>
      )}

      {status === "done" && (
        <div className="flex flex-col gap-4 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 dark:border-emerald-800 dark:bg-emerald-950">
          <div>
            <h3 className="text-sm font-semibold text-emerald-900 dark:text-emerald-100">
              Mandate understood by the agent
            </h3>
            {parsed ? (
              <div className="mt-2 text-zinc-800 dark:text-zinc-200">
                <ObjectView data={parsed} />
              </div>
            ) : (
              <p className="mt-1 text-sm">Mandate received, but the server did not return a mandate structure.</p>
            )}
          </div>

          <div className="border-t border-emerald-200 pt-3 dark:border-emerald-800">
            <h3 className="text-sm font-semibold text-emerald-900 dark:text-emerald-100">
              First decision{decisions.length > 1 ? ` — ${decisions.length} decisions` : ""}
            </h3>
            {decisions.length > 0 ? (
              <ul className="mt-2 flex flex-col gap-4">
                {decisions.map((decision) => (
                  <li key={decision.id}>
                    <dl className="flex flex-col gap-2 text-sm text-zinc-800 dark:text-zinc-200">
                      <div className="flex gap-3">
                        <dt className="w-40 shrink-0 font-medium text-zinc-500 dark:text-zinc-400">Action</dt>
                        <dd>
                          <span className="rounded-full bg-blue-600 px-2 py-0.5 text-xs font-semibold text-white">
                            {decision.action}
                          </span>{" "}
                          {decision.symbol}
                          {typeof decision.qty === "number" && decision.qty > 0 ? ` × ${decision.qty}` : ""}
                        </dd>
                      </div>
                      {typeof decision.price === "number" && (
                        <div className="flex gap-3">
                          <dt className="w-40 shrink-0 font-medium text-zinc-500 dark:text-zinc-400">Price at decision time</dt>
                          <dd>
                            ${decision.price.toFixed(2)}
                            {decision.priceSource ? ` · ${decision.priceSource}` : ""}
                          </dd>
                        </div>
                      )}
                      <div className="flex gap-3">
                        <dt className="w-40 shrink-0 font-medium text-zinc-500 dark:text-zinc-400">Reason</dt>
                        <dd>{decision.reason}</dd>
                      </div>
                      {decision.sources && decision.sources.length > 0 && (
                        <div className="flex gap-3">
                          <dt className="w-40 shrink-0 font-medium text-zinc-500 dark:text-zinc-400">Sources</dt>
                          <dd>{decision.sources.join(", ")}</dd>
                        </div>
                      )}
                    </dl>
                  </li>
                ))}
              </ul>
            ) : rawDecision ? (
              <div className="mt-2 text-zinc-800 dark:text-zinc-200">
                <ObjectView data={rawDecision} />
              </div>
            ) : (
              <p className="mt-1 text-sm">The server did not return a decision. Try again shortly.</p>
            )}
            <p className="mt-3 text-xs text-zinc-600 dark:text-zinc-400">
              This decision is a paper trade — virtual money, not a real transaction.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}

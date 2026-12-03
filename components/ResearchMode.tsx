"use client";

import { useState } from "react";
import { formatUsd, KNOWN_TICKERS, type Quote } from "./types";

/**
 * ResearchMode — mode riset (mode B dari study).
 *
 * The user asks a natural-language question ("NVDA lagi overvalued nggak?").
 * We detect a ticker in the question, fetch its data from `/api/quote` (plus
 * token info from the Tokenized Stocks API via the same route when the
 * backend provides it), and render a sourced research brief.
 *
 * HARD RULE: never invent numbers. Any field the API does not return is
 * rendered as "data tidak tersedia". Valuation judgement is phrased as
 * "tidak bisa dinilai dari data ini" when the underlying data is missing —
 * a price alone cannot say whether a stock is overvalued.
 */

const EXAMPLE_QUESTIONS = [
  "NVDA lagi overvalued nggak?",
  "AAPL aman buat dipegang jangka panjang?",
  "TSLA lagi naik atau turun hari ini?",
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
        "Tidak ada kode saham yang dikenali di pertanyaanmu. Sebutkan kode sahamnya, misalnya NVDA, AAPL, TSLA, atau MSFT.",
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
            : `Server menjawab ${res.status} ${res.statusText}`;
        throw new Error(msg);
      }
      if (!data || typeof data !== "object") throw new Error("Respons quote kosong atau tidak bisa dibaca.");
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
      const message = err instanceof Error ? err.message : "Gagal mengambil data.";
      setError(
        `Data ${ticker} tidak bisa diambil: ${message} Coba lagi beberapa saat lagi, atau tanyakan saham lain.`,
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
          Mode riset
        </h2>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Tanya apa saja tentang saham ter-tokenisasi dengan bahasa sehari-hari. Agen menjawab dengan brief riset
          bersumber dari data harga dan Tokenized Stocks API — tanpa angka karangan.
        </p>
      </div>

      <form onSubmit={handleAsk} className="flex flex-col gap-3">
        <label htmlFor="research-input" className="sr-only">
          Pertanyaan riset
        </label>
        <input
          id="research-input"
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          disabled={busy}
          placeholder="Contoh: NVDA lagi overvalued nggak?"
          className="w-full rounded-lg border border-zinc-300 bg-transparent px-3 py-2.5 text-sm outline-none placeholder:text-zinc-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 disabled:opacity-60 dark:border-zinc-700"
        />
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Coba tanya:</span>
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
          {busy ? "Mencari data…" : "Tanya agen"}
        </button>
      </form>

      {busy && (
        <p role="status" className="text-sm text-zinc-600 dark:text-zinc-400">
          Mengambil harga dan info token…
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
            Brief riset: {quote.symbol}
            {askedTicker ? ` — “${askedQuestion}”` : ""}
          </h3>

          <dl className="flex flex-col gap-2 text-sm">
            <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
              <dt className="shrink-0 font-medium text-zinc-500 sm:w-44 dark:text-zinc-400">Harga saham</dt>
              <dd>
                {quote.price !== null && quote.price !== undefined
                  ? formatUsd(quote.price)
                  : "data tidak tersedia"}
                {quote.source ? ` · sumber: ${quote.source}` : ""}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
              <dt className="shrink-0 font-medium text-zinc-500 sm:w-44 dark:text-zinc-400">
                Harga NAV token (Chainlink)
              </dt>
              <dd>
                {quote.navPrice !== null && quote.navPrice !== undefined
                  ? formatUsd(quote.navPrice)
                  : "data tidak tersedia"}
                {quote.navSource ? ` · ${quote.navSource}` : ""}
                {quote.navStale === true ? " · peringatan: feed NAV basi" : ""}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
              <dt className="shrink-0 font-medium text-zinc-500 sm:w-44 dark:text-zinc-400">Token di Base</dt>
              <dd>
                {quote.tokenSymbol ?? "data tidak tersedia"}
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
              <dt className="shrink-0 font-medium text-zinc-500 sm:w-44 dark:text-zinc-400">Sumber data</dt>
              <dd>
                {quote.allSources && quote.allSources.length > 0
                  ? quote.allSources.join(", ")
                  : "data tidak tersedia"}
              </dd>
            </div>
          </dl>

          <div className="border-t border-blue-200 pt-3 text-sm dark:border-blue-900">
            <h4 className="font-semibold">Penilaian agen</h4>
            {hasAnyPrice ? (
              <p className="mt-1 text-zinc-700 dark:text-zinc-300">
                Harga {quote.symbol} saat ini{" "}
                {formatUsd(quote.navPrice ?? quote.price)} (NAV token / harga saham). Dari harga saja{" "}
                <strong>tidak bisa dinilai</strong> apakah saham ini overvalued atau undervalued — penilaian itu
                butuh data valuasi (mis. P/E, pertumbuhan laba) dan perbandingan dengan peers, yang saat ini{" "}
                <strong>data tidak tersedia</strong> di brief ini. Yang bisa dikatakan: harga di atas adalah
                mark-to-market terbaru dari sumber yang tercantum.
              </p>
            ) : (
              <p className="mt-1 text-zinc-700 dark:text-zinc-300">
                Data harga {quote.symbol} tidak tersedia saat ini, jadi agen tidak bisa memberikan penilaian apa
                pun. Tidak ada angka yang dikarang di brief ini.
              </p>
            )}
            <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-400">
              Brief riset ini bukan saran investasi. Paper trading saja — uang virtual.
            </p>
          </div>
        </article>
      )}
    </section>
  );
}

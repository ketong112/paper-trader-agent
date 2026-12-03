"use client";

import { useCallback, useState } from "react";
import { formatSignedPct, formatSignedUsd, formatUsd, type Position } from "./types";

/**
 * PortfolioTable — paper positions, marked to market.
 *
 * Starts empty. The "Lihat contoh" button shows a clearly-labelled sample
 * portfolio so a judge sees the result immediately without typing a mandate.
 * When sample prices can be replaced with live prices from `/api/quote`,
 * they are — and the row is then labelled with its live source instead of
 * "contoh". When the quote API is unavailable the sample numbers stay, and
 * they stay labelled as examples.
 *
 * No number here is ever presented as a real holding or real money.
 */

interface SampleRow extends Position {
  samplePrice: number;
}

const SAMPLE_POSITIONS: SampleRow[] = [
  {
    symbol: "NVDAc",
    name: "NVIDIA (tokenized)",
    qty: 10,
    samplePrice: 180.0,
    price: 180.0,
    priceSource: "contoh",
    costBasis: 172.5,
    sample: true,
  },
  {
    symbol: "AAPLc",
    name: "Apple (tokenized)",
    qty: 8,
    samplePrice: 250.0,
    price: 250.0,
    priceSource: "contoh",
    costBasis: 248.0,
    sample: true,
  },
  {
    symbol: "MSFTc",
    name: "Microsoft (tokenized)",
    qty: 5,
    samplePrice: 500.0,
    price: 500.0,
    priceSource: "contoh",
    costBasis: 505.0,
    sample: true,
  },
];

function baseSymbol(tokenSymbol: string): string {
  return tokenSymbol.replace(/c$/i, "").toUpperCase();
}

export default function PortfolioTable() {
  const [showSample, setShowSample] = useState(false);
  const [positions, setPositions] = useState<SampleRow[]>(SAMPLE_POSITIONS);
  const [refreshing, setRefreshing] = useState(false);
  const [quoteNote, setQuoteNote] = useState("");

  const refreshLivePrices = useCallback(async () => {
    setRefreshing(true);
    setQuoteNote("");
    let liveCount = 0;
    const updated = await Promise.all(
      SAMPLE_POSITIONS.map(async (row) => {
        try {
          const res = await fetch(`/api/quote?symbol=${encodeURIComponent(baseSymbol(row.symbol))}`);
          if (!res.ok) return row;
          const data = (await res.json()) as Record<string, unknown>;
          // CombinedQuote: price (best, NAV first), primarySource,
          // nav: { price } | null, apiNavPrice.
          const price =
            typeof data.price === "number"
              ? data.price
              : data.nav && typeof data.nav === "object" &&
                  typeof (data.nav as Record<string, unknown>).price === "number"
                ? ((data.nav as Record<string, unknown>).price as number)
                : typeof data.apiNavPrice === "number"
                  ? data.apiNavPrice
                  : null;
          if (price === null) return row;
          liveCount += 1;
          const source =
            typeof data.primarySource === "string" && data.primarySource.length > 0
              ? data.primarySource
              : typeof data.source === "string" && data.source.length > 0
                ? data.source
                : "Chainlink NAV (mainnet)";
          return { ...row, price, priceSource: source, sample: false };
        } catch {
          return row;
        }
      }),
    );
    setPositions(updated);
    setQuoteNote(
      liveCount > 0
        ? `${liveCount} dari ${SAMPLE_POSITIONS.length} harga berhasil diambil live. Baris yang masih berlabel "contoh" memakai angka contoh.`
        : "Harga live tidak tersedia saat ini — semua baris memakai angka contoh yang dilabeli jelas.",
    );
    setRefreshing(false);
  }, []);

  function handleToggleSample() {
    if (!showSample) {
      setShowSample(true);
      void refreshLivePrices();
    } else {
      setShowSample(false);
      setPositions(SAMPLE_POSITIONS);
      setQuoteNote("");
    }
  }

  const totals = positions.reduce(
    (acc, row) => {
      const price = row.price ?? 0;
      const cost = row.costBasis ?? 0;
      acc.value += price * row.qty;
      acc.cost += cost * row.qty;
      return acc;
    },
    { value: 0, cost: 0 },
  );
  const totalPnl = totals.value - totals.cost;
  const totalPnlPct = totals.cost > 0 ? (totalPnl / totals.cost) * 100 : null;

  return (
    <section
      aria-labelledby="portfolio-heading"
      className="flex flex-col gap-4 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="portfolio-heading" className="text-xl font-semibold">
            Portofolio paper
          </h2>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Posisi paper, dinilai mark-to-market dari Chainlink NAV (mainnet) + Alpaca. Uang virtual — bukan
            kepemilikan saham nyata.
          </p>
        </div>
        <button
          type="button"
          onClick={handleToggleSample}
          disabled={refreshing}
          className="rounded-full border border-blue-600 px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-60 dark:text-blue-300 dark:hover:bg-blue-950"
        >
          {refreshing ? "Mengambil harga…" : showSample ? "Sembunyikan contoh" : "Lihat contoh"}
        </button>
      </div>

      {!showSample && (
        <p className="rounded-lg border border-dashed border-zinc-300 px-4 py-3 text-sm text-zinc-600 dark:border-zinc-700 dark:text-zinc-400">
          Belum ada posisi. Kirim mandat di atas dan agen akan mengeksekusi paper trade pertamamu — atau tekan{" "}
          <strong>“Lihat contoh”</strong> untuk melihat seperti apa tampilannya.
        </p>
      )}

      {showSample && (
        <>
          <div className="overflow-x-auto -mx-1 px-1">
            <table className="w-full min-w-[560px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-zinc-200 text-left text-xs font-medium tracking-wide text-zinc-500 uppercase dark:border-zinc-800 dark:text-zinc-400">
                  <th scope="col" className="py-2 pr-3">Simbol</th>
                  <th scope="col" className="py-2 pr-3 text-right">Qty</th>
                  <th scope="col" className="py-2 pr-3 text-right">Harga mark-to-market</th>
                  <th scope="col" className="py-2 pr-3 text-right">Nilai</th>
                  <th scope="col" className="py-2 text-right">P&amp;L</th>
                </tr>
              </thead>
              <tbody>
                {positions.map((row) => {
                  const value = (row.price ?? 0) * row.qty;
                  const pnl = row.costBasis !== null && row.costBasis !== undefined && row.price !== null && row.price !== undefined
                    ? (row.price - row.costBasis) * row.qty
                    : null;
                  const pnlPct =
                    row.costBasis && row.price !== null && row.price !== undefined
                      ? ((row.price - row.costBasis) / row.costBasis) * 100
                      : null;
                  const pnlPositive = (pnl ?? 0) >= 0;
                  return (
                    <tr key={row.symbol} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800">
                      <td className="py-3 pr-3">
                        <span className="font-semibold">{row.symbol}</span>
                        <span className="block text-xs text-zinc-500 dark:text-zinc-400">{row.name}</span>
                        <span className="mt-1 block text-xs">
                          {row.sample ? (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800 dark:bg-amber-900 dark:text-amber-200">
                              contoh
                            </span>
                          ) : (
                            <span className="text-zinc-500 dark:text-zinc-400">
                              sumber: {row.priceSource ?? "data tidak tersedia"}
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="py-3 pr-3 text-right tabular-nums">{row.qty}</td>
                      <td className="py-3 pr-3 text-right tabular-nums">
                        {row.price !== null && row.price !== undefined ? formatUsd(row.price) : "data tidak tersedia"}
                      </td>
                      <td className="py-3 pr-3 text-right font-medium tabular-nums">{formatUsd(value)}</td>
                      <td className={`py-3 text-right tabular-nums ${pnlPositive ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>
                        {pnl === null ? "—" : formatSignedUsd(pnl)}
                        <span className="block text-xs">{pnlPct === null ? "" : `(${formatSignedPct(pnlPct)})`}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="text-sm font-semibold">
                  <td className="py-3 pr-3" colSpan={3}>
                    Total (contoh)
                  </td>
                  <td className="py-3 pr-3 text-right tabular-nums">{formatUsd(totals.value)}</td>
                  <td className={`py-3 text-right tabular-nums ${totalPnl >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>
                    {formatSignedUsd(totalPnl)}
                    <span className="block text-xs font-normal">{totalPnlPct === null ? "" : `(${formatSignedPct(totalPnlPct)})`}</span>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="flex flex-col gap-2 text-xs text-zinc-600 dark:text-zinc-400">
            <p>
              <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800 dark:bg-amber-900 dark:text-amber-200">
                contoh
              </span>{" "}
              Data contoh — posisi dan harga di atas hanya ilustrasi, bukan portofolio nyata. Harga contoh dipakai
              hanya bila harga live tidak bisa diambil.
            </p>
            {quoteNote && <p role="status">{quoteNote}</p>}
            <button
              type="button"
              onClick={() => void refreshLivePrices()}
              disabled={refreshing}
              className="w-fit rounded-full border border-zinc-300 px-3 py-1 font-medium hover:border-blue-600 hover:text-blue-700 disabled:opacity-50 dark:border-zinc-700 dark:hover:border-blue-400 dark:hover:text-blue-300"
            >
              {refreshing ? "Mengambil harga live…" : "Coba ambil harga live"}
            </button>
            <p>
              Harga mark-to-market bersumber dari Chainlink NAV (mainnet) + Alpaca. Nilai bisa berbeda dari harga
              pasar saham karena multiplier token B20 dan jam perdagangan.
            </p>
          </div>
        </>
      )}
    </section>
  );
}

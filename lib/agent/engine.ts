/**
 * lib/agent/engine.ts — deterministic decision engine (no LLM).
 *
 * Input: live prices + NAV + current paper positions + parsed mandate.
 * Output: one decision per symbol: BUY | SELL | HOLD, with a reason in
 * natural language that quotes the actual numbers and sources — nothing
 * invented. The engine runs fully offline from the prices it is given;
 * it never calls an LLM or any external API itself.
 *
 * Rules (in priority order):
 *   1. No usable price, or NAV stale (>4h)        -> HOLD (say why).
 *   2. Position value > maxPct of portfolio       -> SELL the excess.
 *   3. Position down past the profile loss limit  -> SELL all (stop-loss).
 *   4. Underlying price (Alpaca/Finnhub) below Chainlink NAV by more than
 *      the profile discount threshold             -> BUY up to maxPct.
 *   5. NAV dipped vs the last logged NAV for the symbol by more than the
 *      profile dip threshold                      -> BUY up to maxPct.
 *   6. Otherwise                                   -> HOLD (no signal).
 *
 * BUY sizing: fill the position up to maxPct of portfolio value. When the
 * portfolio value is unknown (Alpaca not connected) the engine buys 1
 * share and says so — paper decisions only, no real execution.
 */
import type { CombinedQuote } from "../data/prices";
import { NAV_STALE_AFTER_SECONDS } from "../data/prices";
import type { FeedSymbol } from "../data/nav-feeds";
import {
  BUY_DIP_PCT,
  BUY_DISCOUNT_PCT,
  LOSS_LIMIT_PCT,
  type ParsedMandate,
} from "./mandate";

export type Action = "BUY" | "SELL" | "HOLD";

export interface EnginePosition {
  /** Bare ticker, e.g. "NVDA" (Alpaca) — matched to NVDAc by stripping "c". */
  symbol: string;
  qty: number;
  avgEntryPrice: number;
  marketValue: number;
}

export interface EngineInput {
  quotes: CombinedQuote[];
  positions: EnginePosition[];
  /** Total portfolio value in USD, or null when Alpaca is not connected. */
  portfolioValueUsd: number | null;
  mandate: ParsedMandate;
  /** Last logged NAV per symbol (from the decision log) — dip signal. */
  lastLoggedNav: Partial<Record<FeedSymbol, number>>;
}

export interface Decision {
  action: Action;
  symbol: FeedSymbol;
  /** Shares (virtual). 0 for HOLD. */
  qty: number;
  price: number | null;
  nav: number | null;
  reason: string;
  sources: string[];
  /** 0–1, deterministic from signal strength. */
  confidence: number;
  timestamp: string;
}

const fmtUsd = (n: number) => `$${n.toFixed(2)}`;
const fmtPct = (n: number) => `${n.toFixed(2)}%`;

function positionFor(
  positions: EnginePosition[],
  symbol: FeedSymbol,
): EnginePosition | undefined {
  const bare = symbol.replace(/c$/, "").toUpperCase();
  return positions.find((p) => p.symbol.toUpperCase() === bare);
}

function buyQty(
  price: number,
  currentValue: number,
  maxPct: number,
  portfolioValueUsd: number | null,
): { qty: number; cappedNote: string } {
  if (portfolioValueUsd == null || portfolioValueUsd <= 0) {
    return {
      qty: 1,
      cappedNote:
        "Ukuran 1 saham (virtual) karena nilai portofolio tidak diketahui — Alpaca paper belum terhubung.",
    };
  }
  const targetValue = (maxPct / 100) * portfolioValueUsd;
  const room = targetValue - currentValue;
  if (room <= 0) return { qty: 0, cappedNote: "" };
  const qty = Math.floor(room / price);
  return { qty, cappedNote: "" };
}

export function decideOne(input: EngineInput, quote: CombinedQuote): Decision {
  const { mandate, positions, portfolioValueUsd, lastLoggedNav } = input;
  const symbol = quote.symbol;
  const ts = new Date().toISOString();
  const sources = quote.sources.length > 0 ? quote.sources : ["(tidak ada sumber harga)"];
  const base = {
    symbol,
    price: quote.price,
    nav: quote.nav?.price ?? null,
    sources,
    timestamp: ts,
  };

  // 1. No usable price at all.
  if (quote.price == null) {
    return {
      ...base,
      action: "HOLD",
      qty: 0,
      confidence: 0.9,
      reason: `HOLD ${symbol}: tidak ada harga yang bisa dipakai — Chainlink NAV tidak terbaca dan Alpaca/Finnhub tidak tersedia. Tidak ada keputusan tanpa harga.`,
    };
  }

  // 1b. NAV stale (feed holds last value off-hours, 24/5).
  if (quote.nav && quote.nav.stale) {
    return {
      ...base,
      action: "HOLD",
      qty: 0,
      confidence: 0.9,
      reason: `HOLD ${symbol}: NAV Chainlink ${fmtUsd(quote.nav.price)} sudah berumur ${Math.round(quote.nav.ageSeconds / 60)} menit (terakhir update ${quote.nav.updatedAt}) — melewati batas staleness ${Math.round(NAV_STALE_AFTER_SECONDS / 3600)} jam. Harga usang tidak dipakai untuk keputusan.`,
    };
  }

  const pos = positionFor(positions, symbol);
  const currentValue = pos?.marketValue ?? 0;
  const maxAllowed =
    portfolioValueUsd != null
      ? (mandate.maxPctPerPosition / 100) * portfolioValueUsd
      : null;

  // 2. Overweight vs mandate -> trim.
  if (pos && portfolioValueUsd != null && maxAllowed != null && currentValue > maxAllowed) {
    const excess = currentValue - maxAllowed;
    const qty = Math.max(1, Math.ceil(excess / quote.price));
    return {
      ...base,
      action: "SELL",
      qty,
      confidence: 0.95,
      reason: `SELL ${qty} saham ${symbol} (virtual): posisi ${fmtUsd(currentValue)} melebihi batas mandat ${mandate.maxPctPerPosition}% dari portofolio ${fmtUsd(portfolioValueUsd)} = ${fmtUsd(maxAllowed)}. Kelebihan ${fmtUsd(excess)} dijual. Harga ${fmtUsd(quote.price)} (${quote.primarySource}).`,
    };
  }

  // 3. Stop-loss vs cost basis.
  if (pos && pos.avgEntryPrice > 0) {
    const lossPct = ((quote.price - pos.avgEntryPrice) / pos.avgEntryPrice) * 100;
    const limit = LOSS_LIMIT_PCT[mandate.riskProfile];
    if (lossPct <= -limit) {
      return {
        ...base,
        action: "SELL",
        qty: pos.qty,
        confidence: 0.95,
        reason: `SELL ${pos.qty} saham ${symbol} (virtual): harga ${fmtUsd(quote.price)} turun ${fmtPct(Math.abs(lossPct))} dari harga beli rata-rata ${fmtUsd(pos.avgEntryPrice)} — melewati batas rugi profil ${mandate.riskProfile} (${limit}%). Harga dari ${quote.primarySource}.`,
      };
    }
  }

  // 4. Discount: underlying price below Chainlink NAV.
  const underlying = quote.alpaca.price ?? quote.finnhub.price;
  const underlyingSource = quote.alpaca.price != null
    ? quote.alpaca.source
    : quote.finnhub.price != null
      ? quote.finnhub.source
      : null;
  if (underlying != null && quote.nav) {
    const discountPct = ((quote.nav.price - underlying) / quote.nav.price) * 100;
    const threshold = BUY_DISCOUNT_PCT[mandate.riskProfile];
    if (discountPct >= threshold) {
      const { qty, cappedNote } = buyQty(
        quote.price,
        currentValue,
        mandate.maxPctPerPosition,
        portfolioValueUsd,
      );
      if (qty <= 0) {
        return {
          ...base,
          action: "HOLD",
          qty: 0,
          confidence: 0.8,
          reason: `HOLD ${symbol}: harga underlying ${fmtUsd(underlying)} (${underlyingSource}) ${fmtPct(discountPct)} di bawah NAV Chainlink ${fmtUsd(quote.nav.price)} — sinyal beli ada, tapi posisi sudah mencapai batas mandat ${mandate.maxPctPerPosition}% (${fmtUsd(currentValue)}).`,
        };
      }
      return {
        ...base,
        action: "BUY",
        qty,
        confidence: Math.min(0.9, 0.5 + discountPct / 10),
        reason: `BUY ${qty} saham ${symbol} (virtual): harga underlying ${fmtUsd(underlying)} (${underlyingSource}) ${fmtPct(discountPct)} di bawah NAV Chainlink ${fmtUsd(quote.nav.price)} — token murah vs nilai aset bersihnya, melewati ambang beli profil ${mandate.riskProfile} (${threshold}%). Posisi saat ini ${fmtUsd(currentValue)}, batas mandat ${mandate.maxPctPerPosition}%${portfolioValueUsd != null ? ` dari ${fmtUsd(portfolioValueUsd)}` : ""}. ${cappedNote}`.trim(),
      };
    }
  }

  // 5. Dip vs last logged NAV.
  const lastNav = lastLoggedNav[symbol];
  if (lastNav != null && quote.nav) {
    const dipPct = ((lastNav - quote.nav.price) / lastNav) * 100;
    const threshold = BUY_DIP_PCT[mandate.riskProfile];
    if (dipPct >= threshold) {
      const { qty, cappedNote } = buyQty(
        quote.price,
        currentValue,
        mandate.maxPctPerPosition,
        portfolioValueUsd,
      );
      if (qty <= 0) {
        return {
          ...base,
          action: "HOLD",
          qty: 0,
          confidence: 0.8,
          reason: `HOLD ${symbol}: NAV ${fmtUsd(quote.nav.price)} turun ${fmtPct(dipPct)} dari NAV terakhir yang tercatat ${fmtUsd(lastNav)} — sinyal beli ada, tapi posisi sudah mencapai batas mandat ${mandate.maxPctPerPosition}%.`,
        };
      }
      return {
        ...base,
        action: "BUY",
        qty,
        confidence: Math.min(0.85, 0.5 + dipPct / 10),
        reason: `BUY ${qty} saham ${symbol} (virtual): NAV Chainlink ${fmtUsd(quote.nav.price)} turun ${fmtPct(dipPct)} dari NAV terakhir yang tercatat di jurnal (${fmtUsd(lastNav)}) — melewati ambang beli-dip profil ${mandate.riskProfile} (${threshold}%). Posisi saat ini ${fmtUsd(currentValue)}, batas mandat ${mandate.maxPctPerPosition}%. ${cappedNote}`.trim(),
      };
    }
  }

  // 6. No signal -> HOLD, with the honest numbers.
  const navPart =
    quote.nav != null
      ? `NAV Chainlink ${fmtUsd(quote.nav.price)} (update ${quote.nav.updatedAt})`
      : "NAV Chainlink tidak tersedia";
  const underlyingPart =
    underlying != null
      ? `, harga underlying ${fmtUsd(underlying)} (${underlyingSource})`
      : ", harga underlying tidak tersedia (Alpaca/Finnhub belum terhubung)";
  const positionPart =
    pos != null
      ? ` Posisi saat ini ${pos.qty} saham (${fmtUsd(currentValue)}), batas mandat ${mandate.maxPctPerPosition}%${maxAllowed != null ? ` = ${fmtUsd(maxAllowed)}` : ""}.`
      : " Belum ada posisi.";
  return {
    ...base,
    action: "HOLD",
    qty: 0,
    confidence: 0.85,
    reason: `HOLD ${symbol}: tidak ada sinyal beli/jual. ${navPart}${underlyingPart}.${positionPart} Mandat ${mandate.riskProfile}: jangan churn tanpa alasan.`,
  };
}

/** Run the engine for every quote. Symbols are decided independently. */
export function decideAll(input: EngineInput): Decision[] {
  return input.quotes.map((q) => decideOne(input, q));
}

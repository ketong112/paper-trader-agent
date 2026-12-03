/**
 * Shared UI types for Paper Trader Agent.
 *
 * These describe what the UI expects from the API routes
 * (`/api/mandate`, `/api/decide`, `/api/quote`). The API worker owns the
 * server side; the UI reads responses defensively — any missing field is
 * rendered as "data tidak tersedia" instead of invented.
 *
 * Everything marked `sample: true` is clearly-labelled example data shown
 * so a judge can see the product without typing a mandate first. Sample
 * prices are never presented as live prices.
 */

export type AgentAction = "BUY" | "SELL" | "HOLD";

export interface Decision {
  id: string;
  timestamp: string;
  action: AgentAction;
  symbol: string;
  qty?: number | null;
  /** Price per share at the moment the decision was made (USD). */
  price?: number | null;
  /** Where that price came from, e.g. "Chainlink NAV (mainnet)". */
  priceSource?: string | null;
  /** Plain-language reason for the decision. */
  reason: string;
  /** Sources the agent used, e.g. ["Alpaca quote", "Chainlink NAV"]. */
  sources?: string[];
  /** Outcome so far, e.g. "+2.1% since decision". Free text, optional. */
  result?: string | null;
  /** Base Sepolia anchor tx hash, if the decision was anchored onchain. */
  anchorTx?: string | null;
  /** True when this is clearly-labelled example data, not a real decision. */
  sample?: boolean;
}

export interface Position {
  symbol: string;
  /** Underlying company name, e.g. "NVIDIA". */
  name?: string | null;
  qty: number;
  /** Mark-to-market price per share (USD). Null = unavailable. */
  price?: number | null;
  /** Where the price came from, e.g. "Chainlink NAV (mainnet)". */
  priceSource?: string | null;
  /** Average cost basis per share (USD). Null = unknown. */
  costBasis?: number | null;
  /** True when this row is clearly-labelled example data. */
  sample?: boolean;
}

export interface Quote {
  symbol: string;
  price?: number | null;
  source?: string | null;
  /** Tokenized-stock info when the API provides it. */
  tokenAddress?: string | null;
  tokenSymbol?: string | null;
  navPrice?: number | null;
  multiplier?: number | null;
  /** Chainlink NAV feed details (from CombinedQuote.nav). */
  navSource?: string | null;
  navUpdatedAt?: string | null;
  navStale?: boolean | null;
  /** All sources the quote API consulted. */
  allSources?: string[];
  /** Raw payload kept for display when the shape differs. */
  raw?: unknown;
}

/** Known tokenized-stock tickers the research mode recognises in a question. */
export const KNOWN_TICKERS = [
  "NVDA",
  "AAPL",
  "MSFT",
  "GOOGL",
  "GOOG",
  "AMZN",
  "META",
  "TSLA",
  "AMD",
  "AVGO",
  "NFLX",
  "HOOD",
  "MSTR",
  "CRCL",
  "INTC",
  "MU",
  "SMCI",
  "SPYX",
] as const;

export function formatUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "data tidak tersedia";
  }
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatSignedUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "—";
  }
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}${Math.abs(value).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatSignedPct(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "—";
  }
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}${Math.abs(value).toFixed(2)}%`;
}

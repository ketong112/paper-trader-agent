/**
 * lib/data/prices.ts — price layer for the Paper Trader Agent.
 *
 * Sources (every displayed price is labelled with its source):
 *   1. Chainlink NAV feeds (Base mainnet, via viem + public RPC) — the
 *      mark-to-market price. `latestRoundData()`, decimals 8. Only the 14
 *      symbols in ./nav-feeds.ts have a feed.
 *   2. Coinbase Tokenized Stocks API (no key) — token list + `nav_price`.
 *      WARNING (verified 3 Dec 2026): `nav_price` lags the on-chain feed
 *      (NVDAc: API 148.51 vs feed 149.60 in the same minute). Never use it
 *      for mark-to-market; it is shown only as a cross-check.
 *   3. Alpaca paper (./alpaca.ts) + Finnhub (./finnhub.ts) — underlying
 *      stock quotes, only when their API keys are configured.
 *
 * No price is ever mocked. When a source is unavailable the quote reports
 * `available: false` with a reason instead of inventing a number.
 */
import { createPublicClient, http } from "viem";
import { base } from "viem/chains";
import {
  BASE_MAINNET_RPC,
  FEED_SYMBOLS,
  NAV_FEEDS,
  TOKENIZED_STOCKS_API,
  normalizeSymbol,
  resolveFeedAddress,
  underlyingTicker,
  type FeedSymbol,
} from "./nav-feeds";
import { getAlpacaQuote } from "./alpaca";
import { getFinnhubQuote } from "./finnhub";

export const NAV_SOURCE = "Chainlink NAV (Base mainnet)";
export const TOKEN_API_SOURCE = "Tokenized Stocks API (Base)";

/** Feed data is 24/5; off-hours it holds the last value. Older than this = stale. */
export const NAV_STALE_AFTER_SECONDS = 4 * 60 * 60; // 4h

const AGGREGATOR_ABI = [
  {
    name: "latestRoundData",
    type: "function",
    stateMutability: "view",
    inputs: [],
    outputs: [
      { name: "roundId", type: "uint80" },
      { name: "answer", type: "int256" },
      { name: "startedAt", type: "uint256" },
      { name: "updatedAt", type: "uint256" },
      { name: "answeredInRound", type: "uint80" },
    ],
  },
  {
    name: "decimals",
    type: "function",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint8" }],
  },
  {
    name: "description",
    type: "function",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "string" }],
  },
] as const;

const publicClient = createPublicClient({
  chain: base,
  transport: http(BASE_MAINNET_RPC),
});

export interface TokenInfo {
  symbol: string;
  address: string | null;
  name: string | null;
  decimals: number | null;
  multiplier: number | null;
  /** nav_price from the API — LAGS the on-chain feed. Cross-check only. */
  navPrice: number | null;
  navPriceUpdatedAt: string | null;
  supply: number | null;
}

export interface NavQuote {
  symbol: FeedSymbol;
  feed: `0x${string}`;
  feedSource: "live /nav-feeds" | "verified fallback";
  price: number;
  decimals: number;
  description: string | null;
  updatedAt: string;
  ageSeconds: number;
  stale: boolean;
  source: typeof NAV_SOURCE;
}

export interface SourceQuote {
  available: boolean;
  price: number | null;
  reason?: string;
  source: string;
}

export interface CombinedQuote {
  symbol: FeedSymbol;
  underlying: string;
  tokenAddress: string | null;
  /** Best price for display: Chainlink NAV when available, else Alpaca/Finnhub. */
  price: number | null;
  primarySource: string;
  nav: NavQuote | null;
  /** API nav_price — shown for transparency, never used for mark-to-market. */
  apiNavPrice: number | null;
  apiNavUpdatedAt: string | null;
  alpaca: SourceQuote;
  finnhub: SourceQuote;
  sources: string[];
  timestamp: string;
}

// --- Tokenized Stocks API (no key) ----------------------------------------

let tokenListCache: { at: number; tokens: TokenInfo[] } | null = null;
const TOKEN_LIST_TTL_MS = 5 * 60 * 1000;

interface TokenApiEntry {
  symbol?: string;
  address?: string;
  contract_address?: string;
  name?: string;
  decimals?: number;
  multiplier?: string | number;
  nav_price?: string | number;
  nav_updated_at?: string;
  updated_at?: string;
  total_supply?: string | number;
  supply?: string | number;
}

function parseTokenEntry(e: TokenApiEntry): TokenInfo {
  const num = (v: string | number | undefined): number | null => {
    if (v === undefined || v === null) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  return {
    symbol: e.symbol ?? "",
    address: e.address ?? e.contract_address ?? null,
    name: e.name ?? null,
    decimals: typeof e.decimals === "number" ? e.decimals : null,
    multiplier: num(e.multiplier),
    navPrice: num(e.nav_price),
    navPriceUpdatedAt: e.nav_updated_at ?? e.updated_at ?? null,
    supply: num(e.total_supply ?? e.supply),
  };
}

/** List all tokenized stocks (478 tokens, one page). Cached 5 min in-memory. */
export async function listTokens(): Promise<TokenInfo[]> {
  const now = Date.now();
  if (tokenListCache && now - tokenListCache.at < TOKEN_LIST_TTL_MS) {
    return tokenListCache.tokens;
  }
  const res = await fetch(`${TOKENIZED_STOCKS_API}?page_size=500`, {
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error(`Tokenized Stocks API HTTP ${res.status}`);
  }
  const data: unknown = await res.json();
  const list: TokenApiEntry[] = Array.isArray(data)
    ? (data as TokenApiEntry[])
    : Array.isArray((data as { tokens?: unknown }).tokens)
      ? ((data as { tokens: TokenApiEntry[] }).tokens as TokenApiEntry[])
      : [];
  const tokens = list.map(parseTokenEntry).filter((t) => t.symbol);
  tokenListCache = { at: now, tokens };
  return tokens;
}

export async function getTokenInfo(
  symbol: FeedSymbol,
): Promise<TokenInfo | null> {
  try {
    const tokens = await listTokens();
    return tokens.find((t) => t.symbol === symbol) ?? null;
  } catch {
    return null;
  }
}

// --- Chainlink NAV feed (Base mainnet, via viem) ---------------------------

export async function getNavQuote(
  symbol: FeedSymbol,
  tokenAddress?: string | null,
): Promise<NavQuote> {
  const resolved = await resolveFeedAddress(symbol, tokenAddress);
  const feed = resolved?.address ?? NAV_FEEDS[symbol];
  if (!feed) throw new Error(`No Chainlink NAV feed for ${symbol}`);
  const [round, decimals, description] = await Promise.all([
    publicClient.readContract({
      address: feed,
      abi: AGGREGATOR_ABI,
      functionName: "latestRoundData",
    }),
    publicClient
      .readContract({
        address: feed,
        abi: AGGREGATOR_ABI,
        functionName: "decimals",
      })
      .catch(() => 8),
    publicClient
      .readContract({
        address: feed,
        abi: AGGREGATOR_ABI,
        functionName: "description",
      })
      .catch(() => null),
  ]);
  const answer = round[1];
  const updatedAtSec = Number(round[3]);
  if (answer <= BigInt(0)) throw new Error(`Feed ${symbol} returned non-positive answer`);
  const price = Number(answer) / 10 ** decimals;
  const ageSeconds = Math.max(
    0,
    Math.floor(Date.now() / 1000) - updatedAtSec,
  );
  return {
    symbol,
    feed,
    feedSource: resolved?.source ?? "verified fallback",
    price,
    decimals,
    description,
    updatedAt: new Date(updatedAtSec * 1000).toISOString(),
    ageSeconds,
    stale: ageSeconds > NAV_STALE_AFTER_SECONDS,
    source: NAV_SOURCE,
  };
}

// --- Combined quote ---------------------------------------------------------

export async function getQuote(symbolInput: string): Promise<CombinedQuote> {
  const symbol = normalizeSymbol(symbolInput);
  if (!symbol) {
    throw new Error(
      `Unknown symbol "${symbolInput}". Only the 14 tokens with a Chainlink NAV feed are supported: ${FEED_SYMBOLS.join(", ")}`,
    );
  }
  const underlying = underlyingTicker(symbol);
  // Token address first: it lets getNavQuote match the live /nav-feeds
  // entry (keyed by contract address) instead of the verified fallback.
  const tokenInfo = await getTokenInfo(symbol);
  const [nav, alpaca, finnhub] = await Promise.all([
    getNavQuote(symbol, tokenInfo?.address).catch((e: Error) => {
      // NAV failure is reported, never faked.
      return { error: e.message } as const;
    }),
    getAlpacaQuote(underlying),
    getFinnhubQuote(underlying),
  ]);

  const navQuote = "error" in nav ? null : nav;
  const navError = "error" in nav ? nav.error : null;

  const sources: string[] = [];
  if (navQuote) sources.push(NAV_SOURCE);
  if (tokenInfo?.navPrice != null) sources.push(TOKEN_API_SOURCE);
  if (alpaca.available && alpaca.price != null) sources.push(alpaca.source);
  if (finnhub.available && finnhub.price != null) sources.push(finnhub.source);

  // Mark-to-market price: Chainlink NAV first. Fall back to Alpaca/Finnhub
  // underlying quote only when the feed is unreachable (labelled as such).
  let price: number | null = null;
  let primarySource = "unavailable";
  if (navQuote) {
    price = navQuote.price;
    primarySource = NAV_SOURCE;
  } else if (alpaca.available && alpaca.price != null) {
    price = alpaca.price;
    primarySource = `${alpaca.source} (underlying, NAV feed unreachable: ${navError})`;
  } else if (finnhub.available && finnhub.price != null) {
    price = finnhub.price;
    primarySource = `${finnhub.source} (underlying, NAV feed unreachable: ${navError})`;
  }

  return {
    symbol,
    underlying,
    tokenAddress: tokenInfo?.address ?? null,
    price,
    primarySource,
    nav: navQuote,
    apiNavPrice: tokenInfo?.navPrice ?? null,
    apiNavUpdatedAt: tokenInfo?.navPriceUpdatedAt ?? null,
    alpaca,
    finnhub,
    sources,
    timestamp: new Date().toISOString(),
  };
}

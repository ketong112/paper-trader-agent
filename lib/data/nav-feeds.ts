/**
 * lib/data/nav-feeds.ts — Chainlink NAV feed addresses (B20, Base mainnet).
 *
 * Source of truth (verified live 3 Dec 2026, see
 * ~/workspace/base-stocks/api-verification-2026-12-03.md §2):
 * `GET https://api.coinbase.com/v1/tokenized-stocks/nav-feeds` returns
 * exactly these 14 feeds. Only these 14 tokens have an on-chain Chainlink
 * NAV feed — the other ~464 tokens in the Tokenized Stocks API list do not.
 *
 * The map below is the verified fallback. At runtime we re-fetch
 * `/nav-feeds` live and prefer it; if that fetch fails we fall back here,
 * so a stale API response never breaks mark-to-market.
 */

export const TOKENIZED_STOCKS_API =
  "https://api.coinbase.com/v1/tokenized-stocks";

export const BASE_MAINNET_RPC =
  process.env.NEXT_PUBLIC_BASE_MAINNET_RPC ?? "https://mainnet.base.org";

/** The 14 B20 symbols with a Chainlink NAV feed (verified 3 Dec 2026). */
export const FEED_SYMBOLS = [
  "NVDAc",
  "AAPLc",
  "TSLAc",
  "GOOGLc",
  "METAc",
  "MSFTc",
  "AMZNc",
  "CRCLc",
  "MSTRc",
  "SPCXc",
  "ANTc",
  "SNDKc",
  "INTCc",
  "COINc",
] as const;

export type FeedSymbol = (typeof FEED_SYMBOLS)[number];

/** Mega-cap tech subset — used when a mandate says "only mega-cap tech". */
export const MEGA_CAP_TECH: FeedSymbol[] = [
  "NVDAc",
  "AAPLc",
  "MSFTc",
  "GOOGLc",
  "METAc",
  "AMZNc",
  "TSLAc",
];

/** Verified feed addresses, Base mainnet (chainId 8453). */
export const NAV_FEEDS: Record<FeedSymbol, `0x${string}`> = {
  NVDAc: "0x04689a41629776563E6822F76f2e57D148d28513",
  AAPLc: "0x787f13dEa48Db0897CbCDD985de77809D837F988",
  TSLAc: "0xFaf869185383a24F8cb00e27BdA6b63B9905DCb4",
  GOOGLc: "0x5bF49E0ffA937CE2FfF033c739aD7C634c4D34F2",
  METAc: "0x6526aE6797A76123638b863AeE4dD27Ba4E4b27D",
  MSFTc: "0xeB10A6c9aa7E537aEd766C08c35Dae35B321b18c",
  AMZNc: "0x06A8E4b3aBB3B7543d8396FB2B763d22820cB295",
  CRCLc: "0x0231cF2635D1E17bB5c2462cc7504Ba1fBd61f33",
  MSTRc: "0xB3cE282CD188b35DA0E38D8Bc7d58e33173D202a",
  SPCXc: "0x6A634B235903C4ad6376892180d6fF8612e3Fa68",
  ANTc: "0xeEDc7412E991a3F2BD693eb2aC7fB0F27d4660dA",
  SNDKc: "0x388b0dC46C0Fb05A74BeE0994fa5b02c6Fcca2eA",
  INTCc: "0xAB657C39bac0D5886250D70849e2E3E008F2EECB",
  COINc: "0x408e44f504A7371a345F03a73dDC96A4b48e8aa7",
};

export function isFeedSymbol(value: string): value is FeedSymbol {
  return (FEED_SYMBOLS as readonly string[]).includes(value);
}

/**
 * Normalise user input to a feed symbol: "nvda" -> "NVDAc", "NVDAc" -> "NVDAc".
 * Returns null when the input is not one of the 14 symbols.
 */
export function normalizeSymbol(input: string): FeedSymbol | null {
  const t = input.trim();
  if (isFeedSymbol(t)) return t;
  // Case-insensitive match ("nvdac" / "NVDAC" -> "NVDAc"), and bare ticker
  // ("NVDA" -> "NVDAc").
  const upper = t.toUpperCase();
  for (const s of FEED_SYMBOLS) {
    if (s.toUpperCase() === upper) return s;
  }
  const withC = `${upper}C`;
  for (const s of FEED_SYMBOLS) {
    if (s.toUpperCase() === withC) return s;
  }
  return null;
}

/** Underlying (non-tokenized) ticker: "NVDAc" -> "NVDA". Used for Alpaca/Finnhub. */
export function underlyingTicker(symbol: FeedSymbol): string {
  return symbol.replace(/c$/, "");
}

interface NavFeedsApiEntry {
  contract_address?: string;
  nav_feed_address?: string;
  // Fallbacks for other possible shapes:
  symbol?: string;
  feed_address?: string;
  feedAddress?: string;
  address?: string;
}

/**
 * Fetch the live /nav-feeds list from the Tokenized Stocks API.
 * Live shape (verified 3 Dec 2026):
 *   { "nav_feeds": [{ "contract_address": "0xb200...", "nav_feed_address": "0x..." }] }
 * Returns a contract-address (lowercased) -> feed-address map, or null when
 * the API is unreachable. Callers fall back to the verified NAV_FEEDS
 * constant above.
 */
export async function fetchLiveNavFeeds(): Promise<Record<
  string,
  string
> | null> {
  try {
    const res = await fetch(`${TOKENIZED_STOCKS_API}/nav-feeds?page_size=500`, {
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const data: unknown = await res.json();
    const list: NavFeedsApiEntry[] = Array.isArray(data)
      ? data
      : Array.isArray((data as { nav_feeds?: unknown }).nav_feeds)
        ? ((data as { nav_feeds: NavFeedsApiEntry[] }).nav_feeds as NavFeedsApiEntry[])
        : Array.isArray((data as { feeds?: unknown }).feeds)
          ? ((data as { feeds: NavFeedsApiEntry[] }).feeds as NavFeedsApiEntry[])
          : [];
    const out: Record<string, string> = {};
    for (const entry of list) {
      const feed =
        entry.nav_feed_address ?? entry.feed_address ?? entry.feedAddress;
      const contract = entry.contract_address;
      if (feed && contract) out[contract.toLowerCase()] = feed;
      // Symbol-keyed shape (if the API ever returns one).
      if (feed && entry.symbol) out[entry.symbol] = feed;
    }
    return Object.keys(out).length > 0 ? out : null;
  } catch {
    return null;
  }
}

/**
 * Resolve the feed address for a symbol: live /nav-feeds first (matched by
 * token contract address), verified constant as fallback. Returns null only
 * if the symbol has no feed at all.
 */
export async function resolveFeedAddress(
  symbol: FeedSymbol,
  tokenAddress?: string | null,
): Promise<{ address: `0x${string}`; source: "live /nav-feeds" | "verified fallback" } | null> {
  const live = await fetchLiveNavFeeds();
  if (live && tokenAddress) {
    const liveAddr = live[tokenAddress.toLowerCase()];
    if (liveAddr && /^0x[0-9a-fA-F]{40}$/.test(liveAddr)) {
      return { address: liveAddr as `0x${string}`, source: "live /nav-feeds" };
    }
  }
  if (live) {
    const bySymbol = live[symbol];
    if (bySymbol && /^0x[0-9a-fA-F]{40}$/.test(bySymbol)) {
      return { address: bySymbol as `0x${string}`, source: "live /nav-feeds" };
    }
  }
  const fallback = NAV_FEEDS[symbol];
  if (fallback) return { address: fallback, source: "verified fallback" };
  return null;
}

/**
 * lib/data/finnhub.ts — Finnhub market-data client (backup quote source).
 *
 * Key from env: FINNHUB_API_KEY (free tier, https://finnhub.io/register).
 * When the key is NOT configured every function returns
 * `{ available: false, reason: ... }` — never a crash, never a fake price.
 *
 * No account is created here. Signup is a browser task for the user;
 * the key goes in the Secure Vault.
 */

export const FINNHUB_SOURCE = "Finnhub";

export interface FinnhubQuoteResult {
  available: boolean;
  price: number | null;
  reason?: string;
  source: typeof FINNHUB_SOURCE;
}

/** Real-time US quote. Symbol = bare ticker, e.g. "NVDA". */
export async function getFinnhubQuote(
  underlyingSymbol: string,
): Promise<FinnhubQuoteResult> {
  const key = process.env.FINNHUB_API_KEY?.trim();
  if (!key) {
    return {
      available: false,
      price: null,
      reason:
        "Finnhub API key belum dikonfigurasi (FINNHUB_API_KEY kosong). Quote cadangan Finnhub tidak tersedia.",
      source: FINNHUB_SOURCE,
    };
  }
  try {
    const res = await fetch(
      `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(underlyingSymbol)}&token=${encodeURIComponent(key)}`,
      { cache: "no-store", signal: AbortSignal.timeout(10_000) },
    );
    if (!res.ok) {
      return {
        available: false,
        price: null,
        reason: `Finnhub HTTP ${res.status}.`,
        source: FINNHUB_SOURCE,
      };
    }
    const data = (await res.json()) as { c?: number; error?: string };
    if (data.error) {
      return {
        available: false,
        price: null,
        reason: `Finnhub error: ${data.error}`,
        source: FINNHUB_SOURCE,
      };
    }
    const price = data.c;
    if (price == null || !Number.isFinite(price) || price <= 0) {
      return {
        available: false,
        price: null,
        reason: `Finnhub tidak mengembalikan harga untuk ${underlyingSymbol}.`,
        source: FINNHUB_SOURCE,
      };
    }
    return { available: true, price, source: FINNHUB_SOURCE };
  } catch (e) {
    return {
      available: false,
      price: null,
      reason: `Finnhub quote gagal: ${e instanceof Error ? e.message : String(e)}`,
      source: FINNHUB_SOURCE,
    };
  }
}

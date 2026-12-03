/**
 * lib/data/alpaca.ts — Alpaca paper-trading REST client.
 *
 * Paper trading only (virtual money, no real funds). Keys come from env:
 *   ALPACA_KEY_ID + ALPACA_SECRET_KEY (see .env.example; ALPACA_SECRET is
 *   also accepted as an alias for the secret).
 * Paper base URL: https://paper-api.alpaca.markets
 * Market data:    https://data.alpaca.markets
 *
 * When the keys are NOT configured every function returns
 * `{ available: false, reason: ... }` — it never crashes and never returns
 * a fake price. The agent treats "Alpaca unavailable" as "no positions,
 * no underlying quote", and says so in its reasons.
 *
 * No account is created here. Signup is a browser task for the user
 * (https://app.alpaca.markets/signup); keys go in the Secure Vault.
 */

const PAPER_BASE = "https://paper-api.alpaca.markets";
const DATA_BASE = "https://data.alpaca.markets";

export const ALPACA_SOURCE = "Alpaca paper";

export interface AlpacaStatus {
  available: boolean;
  reason: string;
}

function getKeys(): { keyId: string; secret: string } | null {
  const keyId = process.env.ALPACA_KEY_ID?.trim();
  const secret = (
    process.env.ALPACA_SECRET_KEY ?? process.env.ALPACA_SECRET
  )?.trim();
  if (!keyId || !secret) return null;
  return { keyId, secret };
}

export function alpacaStatus(): AlpacaStatus {
  const keys = getKeys();
  if (!keys) {
    return {
      available: false,
      reason:
        "Alpaca paper API key belum dikonfigurasi (ALPACA_KEY_ID / ALPACA_SECRET_KEY kosong). Paper trading + quote Alpaca tidak tersedia; agen memakai Chainlink NAV saja.",
    };
  }
  return { available: true, reason: "Alpaca paper API key terkonfigurasi." };
}

function headers(): Record<string, string> {
  const keys = getKeys();
  if (!keys) throw new Error("Alpaca key belum dikonfigurasi");
  return {
    "APCA-API-KEY-ID": keys.keyId,
    "APCA-API-SECRET-KEY": keys.secret,
    "Content-Type": "application/json",
  };
}

async function alpacaFetch<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: headers(),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Alpaca HTTP ${res.status}: ${body.slice(0, 200)}`);
  }
  return (await res.json()) as T;
}

export interface AlpacaAccount {
  buyingPower: number | null;
  cash: number | null;
  portfolioValue: number | null;
  currency: string;
}

export type AlpacaAccountResult =
  | { available: true; account: AlpacaAccount }
  | { available: false; reason: string };

export async function getAlpacaAccount(): Promise<AlpacaAccountResult> {
  const status = alpacaStatus();
  if (!status.available) return { available: false, reason: status.reason };
  try {
    const a = await alpacaFetch<{
      buying_power?: string;
      cash?: string;
      portfolio_value?: string;
      currency?: string;
    }>(`${PAPER_BASE}/v2/account`);
    const num = (v?: string) => {
      const n = v === undefined ? NaN : Number(v);
      return Number.isFinite(n) ? n : null;
    };
    return {
      available: true,
      account: {
        buyingPower: num(a.buying_power),
        cash: num(a.cash),
        portfolioValue: num(a.portfolio_value),
        currency: a.currency ?? "USD",
      },
    };
  } catch (e) {
    return {
      available: false,
      reason: `Alpaca account gagal dibaca: ${e instanceof Error ? e.message : String(e)}`,
    };
  }
}

export interface AlpacaPosition {
  symbol: string;
  qty: number;
  avgEntryPrice: number;
  marketValue: number;
  unrealizedPl: number;
  currentPrice: number | null;
}

export type AlpacaPositionsResult =
  | { available: true; positions: AlpacaPosition[] }
  | { available: false; reason: string };

export async function getAlpacaPositions(): Promise<AlpacaPositionsResult> {
  const status = alpacaStatus();
  if (!status.available) return { available: false, reason: status.reason };
  try {
    const list = await alpacaFetch<
      Array<{
        symbol: string;
        qty: string;
        avg_entry_price: string;
        market_value: string;
        unrealized_pl: string;
        current_price?: string;
      }>
    >(`${PAPER_BASE}/v2/positions`);
    return {
      available: true,
      positions: list.map((p) => ({
        symbol: p.symbol,
        qty: Number(p.qty),
        avgEntryPrice: Number(p.avg_entry_price),
        marketValue: Number(p.market_value),
        unrealizedPl: Number(p.unrealized_pl),
        currentPrice:
          p.current_price !== undefined ? Number(p.current_price) : null,
      })),
    };
  } catch (e) {
    return {
      available: false,
      reason: `Alpaca positions gagal dibaca: ${e instanceof Error ? e.message : String(e)}`,
    };
  }
}

export interface AlpacaQuoteResult {
  available: boolean;
  price: number | null;
  reason?: string;
  source: typeof ALPACA_SOURCE;
}

/** Latest underlying-stock quote (IEX, paper data feed). Symbol = bare ticker, e.g. "NVDA". */
export async function getAlpacaQuote(
  underlyingSymbol: string,
): Promise<AlpacaQuoteResult> {
  const status = alpacaStatus();
  if (!status.available) {
    return {
      available: false,
      price: null,
      reason: status.reason,
      source: ALPACA_SOURCE,
    };
  }
  try {
    const data = await alpacaFetch<{
      quotes?: Record<string, { ap?: number; bp?: number }>;
    }>(
      `${DATA_BASE}/v2/stocks/quotes?symbols=${encodeURIComponent(underlyingSymbol)}`,
    );
    const q = data.quotes?.[underlyingSymbol.toUpperCase()];
    const price = q?.ap ?? q?.bp ?? null;
    if (price == null || !Number.isFinite(price)) {
      return {
        available: false,
        price: null,
        reason: `Alpaca tidak mengembalikan quote untuk ${underlyingSymbol}.`,
        source: ALPACA_SOURCE,
      };
    }
    return { available: true, price, source: ALPACA_SOURCE };
  } catch (e) {
    return {
      available: false,
      price: null,
      reason: `Alpaca quote gagal: ${e instanceof Error ? e.message : String(e)}`,
      source: ALPACA_SOURCE,
    };
  }
}

export interface AlpacaOrderResult {
  available: boolean;
  orderId?: string;
  status?: string;
  reason?: string;
}

/**
 * Place a PAPER order (virtual money only). Only called explicitly — the
 * decide route does NOT auto-execute; it logs decisions. Returns
 * available:false when keys are missing.
 */
export async function placePaperOrder(args: {
  symbol: string; // bare ticker, e.g. "NVDA"
  qty: number;
  side: "buy" | "sell";
}): Promise<AlpacaOrderResult> {
  const status = alpacaStatus();
  if (!status.available) return { available: false, reason: status.reason };
  if (!Number.isFinite(args.qty) || args.qty <= 0) {
    return { available: false, reason: `qty tidak valid: ${args.qty}` };
  }
  try {
    const res = await fetch(`${PAPER_BASE}/v2/orders`, {
      method: "POST",
      headers: headers(),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({
        symbol: args.symbol,
        qty: args.qty,
        side: args.side,
        type: "market",
        time_in_force: "day",
      }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      return {
        available: false,
        reason: `Alpaca order ditolak HTTP ${res.status}: ${body.slice(0, 200)}`,
      };
    }
    const order = (await res.json()) as { id?: string; status?: string };
    return {
      available: true,
      orderId: order.id,
      status: order.status,
    };
  } catch (e) {
    return {
      available: false,
      reason: `Alpaca order gagal: ${e instanceof Error ? e.message : String(e)}`,
    };
  }
}

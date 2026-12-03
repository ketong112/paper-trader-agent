import { NextResponse } from "next/server";
import { getQuote } from "@/lib/data/prices";
import { FEED_SYMBOLS, normalizeSymbol } from "@/lib/data/nav-feeds";

/**
 * GET /api/quote?symbol=NVDAc
 * Live price + Chainlink NAV + source labels for one tokenized stock.
 * Never 500s on a missing key: Alpaca/Finnhub report available:false
 * inside the payload. Unknown symbol -> 400 with the allowed list.
 */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const raw = (searchParams.get("symbol") ?? "NVDAc").trim();
  const symbol = normalizeSymbol(raw);
  if (!symbol) {
    return NextResponse.json(
      {
        error: `Unknown symbol "${raw}".`,
        allowedSymbols: [...FEED_SYMBOLS],
        hint: "Only the 14 tokens with a Chainlink NAV feed are supported (e.g. NVDAc, AAPLc).",
      },
      { status: 400 },
    );
  }
  try {
    const quote = await getQuote(symbol);
    return NextResponse.json(quote);
  } catch (e) {
    return NextResponse.json(
      {
        error: `Failed to fetch quote for ${symbol}.`,
        detail: e instanceof Error ? e.message : String(e),
        symbol,
      },
      { status: 502 },
    );
  }
}

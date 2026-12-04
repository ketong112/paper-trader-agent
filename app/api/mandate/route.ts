import { NextResponse } from "next/server";
import { parseMandate } from "@/lib/agent/mandate";

/**
 * POST /api/mandate
 * Body: { "mandate": "conservative, max 20% per position, only mega-cap tech" }
 * Returns the parsed mandate structure. No LLM involved — keyword parser
 * with safe defaults (see lib/agent/mandate.ts).
 */
export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Body must be valid JSON: { \"mandate\": \"...\" }" },
      { status: 400 },
    );
  }
  const mandate = (body as { mandate?: unknown })?.mandate;
  if (typeof mandate !== "string" || mandate.trim().length === 0) {
    return NextResponse.json(
      {
        error: "Field \"mandate\" (non-empty string) is required.",
        example: {
          mandate:
            "conservative, max 20% per position, only mega-cap tech, don't touch stocks that lost money 2 quarters in a row",
        },
      },
      { status: 400 },
    );
  }
  return NextResponse.json({ mandate: parseMandate(mandate) });
}

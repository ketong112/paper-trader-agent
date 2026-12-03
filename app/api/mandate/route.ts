import { NextResponse } from "next/server";
import { parseMandate } from "@/lib/agent/mandate";

/**
 * POST /api/mandate
 * Body: { "mandate": "konservatif, maks 20% per posisi, hanya mega-cap tech" }
 * Returns the parsed mandate structure. No LLM involved — keyword parser
 * with safe defaults (see lib/agent/mandate.ts).
 */
export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Body harus JSON yang valid: { \"mandate\": \"...\" }" },
      { status: 400 },
    );
  }
  const mandate = (body as { mandate?: unknown })?.mandate;
  if (typeof mandate !== "string" || mandate.trim().length === 0) {
    return NextResponse.json(
      {
        error: "Field \"mandate\" (string, tidak kosong) wajib diisi.",
        example: {
          mandate:
            "konservatif, maks 20% per posisi, hanya mega-cap tech, jangan sentuh saham yang rugi 2 kuartal beruntun",
        },
      },
      { status: 400 },
    );
  }
  return NextResponse.json({ mandate: parseMandate(mandate) });
}

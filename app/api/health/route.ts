import { NextResponse } from "next/server";

/**
 * Placeholder health-check route.
 * Future API routes (mandate, trades, portfolio, decision log) live under app/api/.
 */
export async function GET() {
  return NextResponse.json({
    status: "ok",
    service: "paper-trader-agent",
    network: "base-sepolia",
    paperTrading: true,
  });
}

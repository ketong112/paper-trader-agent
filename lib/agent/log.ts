/**
 * lib/agent/log.ts — decision-log store (local JSON) + batch hashing.
 *
 * Every engine decision is appended to `data/decisions.json` (git-ignored
 * — simulation data is never committed). The file groups decisions into
 * daily batches shaped exactly like
 * ~/workspace/base-stocks/onchain/decisions-sample-2026-12-03.json, so
 * `exportBatch(date)` output can be fed straight to the anchor script
 * (~/workspace/base-stocks/onchain/anchor.mjs).
 *
 * On Vercel the serverless filesystem is READ-ONLY except /tmp, so the
 * log moves to `os.tmpdir()/paper-trader-agent/decisions.json` there.
 * That file is ephemeral (one function instance; cold starts and other
 * instances may not see it). A failed write never fails a decision:
 * `appendDecisions()` returns the in-memory batch hash with
 * `persisted: false` instead of throwing.
 *
 * `batchHash()` is keccak256 of the canonical JSON of a batch — byte-for-
 * byte compatible with `hashDecisionLog()` in onchain/lib.mjs:
 * canonical JSON = sorted keys recursively, no whitespace.
 */
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { keccak256, toHex } from "viem";
import type { Decision } from "./engine";
import type { FeedSymbol } from "../data/nav-feeds";

export const AGENT_NAME = "Paper Trader Agent";
export const LOG_VERSION = 1;
export const ANCHOR_CHAIN = "Base Sepolia (anchor target)";
export const DISCLAIMER =
  "Paper trading — virtual money. Not investment advice. Mark-to-market prices from Chainlink NAV (mainnet) + Alpaca.";

/**
 * Where the decision log lives.
 *
 * Locally: `data/decisions.json` next to the repo (git-ignored).
 * On Vercel (`VERCEL` is set): serverless functions run on a read-only
 * filesystem except /tmp, so the log goes to
 * `os.tmpdir()/paper-trader-agent/decisions.json` instead — ephemeral
 * per function instance (see the header comment).
 */
export const LOG_IS_EPHEMERAL = Boolean(process.env.VERCEL);
export const LOG_FILE = LOG_IS_EPHEMERAL
  ? path.join(os.tmpdir(), "paper-trader-agent", "decisions.json")
  : path.join(process.cwd(), "data", "decisions.json");

export interface LoggedDecision {
  action: Decision["action"];
  symbol: FeedSymbol;
  qty: number;
  price: { value: number; currency: "USD"; source: string } | null;
  reason: string;
  sources: string[];
  confidence: number;
  timestamp: string;
}

export interface DecisionBatch {
  agent: string;
  agentId: null;
  batchDate: string;
  chain: string;
  decisions: LoggedDecision[];
  disclaimer: string;
  mandate: string;
  version: number;
}

interface LogFile {
  agent: string;
  version: number;
  batches: Record<string, DecisionBatch>;
}

/** Today's date in WIB (Asia/Jakarta), YYYY-MM-DD — matches the sample batch. */
export function todayWib(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** Canonical JSON: sorted keys recursively, no whitespace. Same input => same hash. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const keys = Object.keys(value as Record<string, unknown>).sort();
  return `{${keys
    .map(
      (k) =>
        `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`,
    )
    .join(",")}}`;
}

/** keccak256 of the canonical JSON of a decision-log batch. */
export function batchHash(batch: DecisionBatch): string {
  return keccak256(toHex(canonicalJson(batch)));
}

function emptyLogFile(): LogFile {
  return { agent: AGENT_NAME, version: LOG_VERSION, batches: {} };
}

export async function readLogFile(): Promise<LogFile> {
  try {
    const raw = await fs.readFile(LOG_FILE, "utf8");
    const parsed = JSON.parse(raw) as LogFile;
    if (!parsed || typeof parsed !== "object" || !parsed.batches) {
      return emptyLogFile();
    }
    return parsed;
  } catch {
    return emptyLogFile();
  }
}

export function toLoggedDecision(d: Decision): LoggedDecision {
  return {
    action: d.action,
    symbol: d.symbol,
    qty: d.qty,
    price:
      d.price != null
        ? { value: d.price, currency: "USD", source: d.sources[0] ?? "unknown" }
        : null,
    reason: d.reason,
    sources: d.sources,
    confidence: d.confidence,
    timestamp: d.timestamp,
  };
}

/** Build a batch (in memory) from fresh decisions. Pure — no I/O. */
export function buildBatch(
  decisions: Decision[],
  mandateRaw: string,
  date: string = todayWib(),
): DecisionBatch {
  return {
    agent: AGENT_NAME,
    agentId: null,
    batchDate: date,
    chain: ANCHOR_CHAIN,
    decisions: decisions.map(toLoggedDecision),
    disclaimer: DISCLAIMER,
    mandate: mandateRaw,
    version: LOG_VERSION,
  };
}

/**
 * Append decisions to today's batch (WIB date). Creates the log directory
 * if needed.
 *
 * Returns the batch date, today's decision count, and the batch hash
 * (ready for onchain anchoring) — plus whether the log was actually
 * written to disk. A failed write NEVER throws: the hash is computed
 * from the in-memory batch and returned with `persisted: false`, so a
 * decision request always succeeds even on a read-only filesystem.
 */
export async function appendDecisions(
  decisions: Decision[],
  mandateRaw: string,
): Promise<{
  date: string;
  countToday: number;
  hash: string;
  persisted: boolean;
  file: string;
}> {
  const date = todayWib();
  const log = await readLogFile();
  const batch: DecisionBatch =
    log.batches[date] ?? buildBatch([], mandateRaw, date);
  // Keep the first mandate of the day as the batch mandate; later mandates
  // are still visible in each decision's reason.
  batch.decisions.push(...decisions.map(toLoggedDecision));
  log.batches[date] = batch;
  const hash = batchHash(batch);
  let persisted = false;
  try {
    await fs.mkdir(path.dirname(LOG_FILE), { recursive: true });
    await fs.writeFile(LOG_FILE, JSON.stringify(log, null, 2), "utf8");
    persisted = true;
  } catch (e) {
    console.error(
      `[log] could not persist decision log to ${LOG_FILE}:`,
      e instanceof Error ? e.message : String(e),
    );
  }
  return { date, countToday: batch.decisions.length, hash, persisted, file: LOG_FILE };
}

/** Batch for a date in the sample/anchor format, or null if none exists. */
export async function exportBatch(date: string): Promise<DecisionBatch | null> {
  const log = await readLogFile();
  return log.batches[date] ?? null;
}

/** Last logged NAV (price.value) for a symbol, newest first — dip signal input. */
export async function getLastLoggedPrices(): Promise<
  Partial<Record<FeedSymbol, number>>
> {
  const log = await readLogFile();
  const out: Partial<Record<FeedSymbol, number>> = {};
  const dates = Object.keys(log.batches).sort().reverse();
  for (const date of dates) {
    const decisions = log.batches[date]?.decisions ?? [];
    for (let i = decisions.length - 1; i >= 0; i--) {
      const d = decisions[i];
      if (d.price != null && out[d.symbol] === undefined) {
        out[d.symbol] = d.price.value;
      }
    }
  }
  return out;
}

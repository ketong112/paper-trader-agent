/**
 * lib/agent/mandate.ts — parse a mandate written in everyday language
 * (Indonesian or English) into a structured, safe-by-default trading mandate.
 *
 * Keyword-based parser + safe defaults. NO paid LLM, NO LLM API call of
 * any kind. Rules the parser cannot verify from price data alone
 * (e.g. "don't touch stocks that lost money 2 quarters in a row") are kept as
 * TEXT avoid-rules: they are displayed and recorded, NOT guaranteed to
 * be executed — the parser says so explicitly in `notes`.
 */
import {
  FEED_SYMBOLS,
  MEGA_CAP_TECH,
  normalizeSymbol,
  type FeedSymbol,
} from "../data/nav-feeds";

export type RiskProfile = "conservative" | "balanced" | "aggressive";

export interface ParsedMandate {
  raw: string;
  /** Max % of portfolio value in one position. Default 20. */
  maxPctPerPosition: number;
  /** Symbols the agent may trade. Default: all 14 with a Chainlink NAV feed. */
  allowedSymbols: FeedSymbol[];
  riskProfile: RiskProfile;
  /** Text rules from the user ("jangan ..."). Displayed, not guaranteed. */
  avoidRules: string[];
  /** Symbols excluded because an avoid-rule names them (e.g. "jangan sentuh TSLA"). */
  excludedSymbols: FeedSymbol[];
  /** Parser notes: which defaults were applied, what could not be verified. */
  notes: string[];
}

export const DEFAULT_MAX_PCT = 20;
export const DEFAULT_RISK_PROFILE: RiskProfile = "conservative";

/** Loss limit per profile — SELL when a position falls this far below cost. */
export const LOSS_LIMIT_PCT: Record<RiskProfile, number> = {
  conservative: 5,
  balanced: 8,
  aggressive: 12,
};

/** BUY discount threshold per profile (underlying price vs Chainlink NAV). */
export const BUY_DISCOUNT_PCT: Record<RiskProfile, number> = {
  conservative: 0.5,
  balanced: 0.3,
  aggressive: 0.2,
};

/** BUY dip threshold per profile (NAV vs last logged NAV for the symbol). */
export const BUY_DIP_PCT: Record<RiskProfile, number> = {
  conservative: 1.5,
  balanced: 1.0,
  aggressive: 0.5,
};

const TICKER_WORDS: Array<{ word: string; symbol: FeedSymbol }> =
  FEED_SYMBOLS.map((s) => ({ word: s.replace(/c$/, ""), symbol: s }));

function findTickers(text: string): FeedSymbol[] {
  const found: FeedSymbol[] = [];
  for (const { word, symbol } of TICKER_WORDS) {
    const re = new RegExp(`\\b${word}c?\\b`, "i");
    if (re.test(text)) found.push(symbol);
  }
  return found;
}

function parseMaxPct(text: string, notes: string[]): number {
  // "maks 20%", "maksimal 20 persen", "maks 20% per posisi", "max 20%"
  const m =
    text.match(/(?:maks(?:imal)?|max(?:imum)?)\s*(\d{1,3})\s*(?:%|persen|percent)/) ??
    text.match(/(\d{1,3})\s*%\s*(?:per|maks|max)/) ??
    text.match(/(\d{1,3})\s*%/);
  if (!m) {
    notes.push(
      `No per-position limit stated — using the default ${DEFAULT_MAX_PCT}% (safe).`,
    );
    return DEFAULT_MAX_PCT;
  }
  const pct = Math.min(100, Math.max(1, Number(m[1])));
  if (pct !== Number(m[1])) {
    notes.push(`Per-position limit ${m[1]}% is outside 1–100, clamped to ${pct}%.`);
  }
  return pct;
}

function parseRiskProfile(text: string, notes: string[]): RiskProfile {
  if (/agresif|aggressive/.test(text)) return "aggressive";
  if (/seimbang|moderat|balanced|menengah/.test(text)) return "balanced";
  if (/konservatif|conservative|hati-hati|hati\s+hati|aman|defensif|defensive|pelan|cautious/.test(text)) {
    return "conservative";
  }
  notes.push(
    "No risk profile stated — using the conservative default (safest).",
  );
  return DEFAULT_RISK_PROFILE;
}

function parseAllowedSymbols(
  text: string,
  notes: string[],
): { allowed: FeedSymbol[]; mentioned: FeedSymbol[] } {
  const mentioned = findTickers(text);
  if (mentioned.length > 0) {
    return { allowed: mentioned, mentioned };
  }
  if (/mega[\s-]?cap|big tech|teknologi besar|saham besar/.test(text)) {
    notes.push(
      "Limited to mega-cap tech (NVDAc, AAPLc, MSFTc, GOOGLc, METAc, AMZNc, TSLAc).",
    );
    return { allowed: [...MEGA_CAP_TECH], mentioned: [] };
  }
  if (/hanya|only/.test(text)) {
    notes.push(
      "The word 'only' was used but no symbol was recognised — using the default 14 symbols with a Chainlink NAV feed.",
    );
  } else {
    notes.push(
      "No symbol restriction — using the default 14 symbols with a Chainlink NAV feed.",
    );
  }
  return { allowed: [...FEED_SYMBOLS], mentioned: [] };
}

function parseAvoidRules(text: string, notes: string[]): string[] {
  // Split into clauses, keep the ones that forbid something.
  const clauses = text
    .split(/[,;.!?\n]+/)
    .map((c) => c.trim())
    .filter(Boolean);
  const rules: string[] = [];
  for (const clause of clauses) {
    if (/^(jangan|hindari|hindarkan|tidak mau|jangan sentuh|skip|lewati|don't|do not|never|avoid)\b/i.test(clause)) {
      rules.push(clause);
    }
  }
  // Also catch "jangan ..." after "dan" inside a clause.
  const extra = text.match(/(?:jangan|don't|do not)[^,;.!?\n]+/gi) ?? [];
  for (const e of extra) {
    const t = e.trim();
    if (t && !rules.includes(t)) rules.push(t);
  }
  if (rules.length > 0) {
    notes.push(
      "A 'don't ...' rule is recorded as text and shown — it is NOT guaranteed to be executed, because it needs fundamental/news data that is not always available. What can be executed: bans on symbols named by name.",
    );
  }
  return rules;
}

export function parseMandate(raw: string): ParsedMandate {
  const text = raw.toLowerCase();
  const notes: string[] = [];
  const maxPctPerPosition = parseMaxPct(text, notes);
  const riskProfile = parseRiskProfile(text, notes);
  const { allowed } = parseAllowedSymbols(text, notes);
  const avoidRules = parseAvoidRules(raw, notes);

  // Symbols named inside an avoid-rule are excluded (executable part).
  const excludedSymbols: FeedSymbol[] = [];
  for (const rule of avoidRules) {
    for (const s of findTickers(rule)) {
      if (!excludedSymbols.includes(s)) excludedSymbols.push(s);
    }
  }
  if (excludedSymbols.length > 0) {
    notes.push(
      `Symbols excluded by the ban rules: ${excludedSymbols.join(", ")}.`,
    );
  }

  const allowedSymbols = allowed.filter((s) => !excludedSymbols.includes(s));

  return {
    raw,
    maxPctPerPosition,
    allowedSymbols,
    riskProfile,
    avoidRules,
    excludedSymbols,
    notes,
  };
}

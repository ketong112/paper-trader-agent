# lib/agent/

Agent logic.

- `mandate.ts` — keyword parser: everyday-language mandate → structured
  mandate (`maxPctPerPosition`, `allowedSymbols`, `riskProfile`,
  `avoidRules`). Safe defaults (20%, 14 feed symbols, conservative).
  No LLM of any kind. Text avoid-rules are recorded and displayed, not
  guaranteed to be executed — the parser says so in `notes`.
- `engine.ts` — deterministic decision engine (no LLM): BUY on a discount
  vs Chainlink NAV or a dip vs the last logged NAV; SELL when overweight
  vs the mandate or past the profile loss limit; HOLD otherwise. Every
  reason quotes real numbers + sources.
- `log.ts` — decision-log store (locally `data/decisions.json`,
  git-ignored; on Vercel the OS temp dir, ephemeral per function
  instance — a failed write never fails a decision, it returns
  `persisted: false` with the in-memory batch hash instead) + daily
  batches in the anchor-script format + `batchHash()` =
  keccak256 of canonical JSON, byte-compatible with
  `hashDecisionLog()` in `~/workspace/base-stocks/onchain/lib.mjs`.

The agent never touches real funds — paper trading only.

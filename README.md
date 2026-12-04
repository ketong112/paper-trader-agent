# Paper Trader Agent

> An agent that researches and paper-trades tokenized stocks for you — with virtual money.

Built for **Base Stocks Maxxing Season** (Track: Agentic Stock Finance).

## What it does

1. You write an investing mandate in everyday language.
2. The agent researches tokenized stocks on Base within your mandate.
3. It executes **paper trades** (virtual money only) and shows a live
   mark-to-market portfolio valued via Chainlink NAV.
4. Every decision is anchored onchain on **Base Sepolia**, with an
   **ERC-8004** agent identity.

> **Paper trading — virtual money.** No real funds, no real trades, no
> custom contracts, no KYC needed to build or run this app.

## Stack

- Next.js (App Router) + TypeScript + Tailwind CSS
- `wagmi` + `viem` for Base Sepolia (no OnchainKit — retired)
- Alpaca (paper trading) · Finnhub (market data) · CDP (Base wallet/identity)

## Run locally

```bash
npm install
cp .env.example .env.local   # fill in your own keys
npm run dev                  # http://localhost:3000
```

Build check:

```bash
npm run build
```

## Environment variables

See `.env.example`:

| Variable | Purpose |
| --- | --- |
| `ALPACA_KEY_ID` / `ALPACA_SECRET_KEY` | Alpaca paper trading |
| `FINNHUB_API_KEY` | Market data |
| `CDP_API_KEY_ID` / `CDP_API_KEY_SECRET` | Coinbase Developer Platform |
| `NEXT_PUBLIC_BASE_SEPOLIA_RPC` | Base Sepolia RPC (`https://sepolia.base.org`) |

Never commit real keys. `.env.local` is git-ignored.

## Decision log

Every decision from `POST /api/decide` is appended to a JSON log in daily
batches, and the response includes the batch hash (keccak256 of canonical
JSON — byte-compatible with `hashDecisionLog()` in
`~/workspace/base-stocks/onchain/lib.mjs`, ready for onchain anchoring).

- Locally: `data/decisions.json` (git-ignored).
- On Vercel: serverless functions run on a read-only filesystem except
  `/tmp`, so the log goes to the OS temp directory
  (`paper-trader-agent/decisions.json` under it). That file is ephemeral —
  it lives only as long as the function instance does, so the journal may
  look empty after a cold start. Decisions are still returned in the API
  response either way: a failed write never fails the request — the
  response carries `logged.persisted: false` and a note instead.

## Project structure

```
app/            # main page + api/ routes (health placeholder for now)
components/     # UI components (placeholder)
lib/
  data/         # market-data layer (planned)
  agent/        # agent logic: mandate → research → paper trade (planned)
  onchain/      # wagmi/viem, decision anchoring, ERC-8004 (planned)
```

## Status

Scaffold stage — UI shell + placeholders only. Agent wiring, portfolio
valuation, and onchain anchoring are next.

## Author

ardi ketong

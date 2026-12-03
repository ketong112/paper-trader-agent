# lib/data/

Market-data layer.

- `nav-feeds.ts` — the 14 B20 symbols with a Chainlink NAV feed + their
  verified feed addresses (Base mainnet). Live `/nav-feeds` is fetched at
  runtime; the verified map is the fallback.
- `prices.ts` — combined quote: Chainlink NAV via viem (`latestRoundData`,
  decimals 8, public RPC `https://mainnet.base.org`) is the mark-to-market
  price; Tokenized Stocks API `nav_price` is shown only as a cross-check
  (it lags the on-chain feed). Alpaca/Finnhub quotes are merged in when
  their keys are configured.
- `alpaca.ts` — Alpaca paper-trading REST (account, positions, quote,
  paper order). Returns `{ available: false, reason }` when keys are
  missing — never crashes, never fakes a price.
- `finnhub.ts` — Finnhub quote (backup). Same unavailable contract.

No API keys are stored here — see `.env.example`. Every displayed price
carries its source label.

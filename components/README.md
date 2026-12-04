# components/

UI components for Paper Trader Agent (client components, Tailwind).

- `types.ts` — shared UI types (`Decision`, `Position`, `Quote`) + USD formatters.
  Describes what the UI expects from `/api/mandate`, `/api/decide`, `/api/quote`;
  responses are read defensively — missing fields render as "data not available".
- `MandateForm` — everyday-language mandate input + 3 ready-made examples
  (conservative, aggressive, one stock). POSTs to `/api/mandate` then `/api/decide`,
  shows the parsed mandate + first decision, or a clear error.
- `PortfolioTable` — paper positions, mark-to-market. Starts empty; a "View sample"
  button shows a clearly-labelled sample portfolio and tries to replace sample
  prices with live prices from `/api/quote`.
- `DecisionLog` — decision journal. Tries `GET /api/decide`, falls back to
  clearly-labelled static example decisions. Each row expands: price at decision
  time, reason, sources, Base Sepolia anchor tx.
- `ResearchMode` — natural-language research questions. Detects a ticker,
  fetches `/api/quote`, renders a sourced brief. Never invents numbers.

Planned (not yet built):

- `WalletConnect` — Base Sepolia wallet connection (wagmi).

Honesty rules enforced in every component: "Paper trading — virtual money"
label; sample data is always labelled "sample"; no real-money, return, or
"B20 di Sepolia" claims anywhere.

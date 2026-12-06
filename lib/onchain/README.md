# lib/onchain/

Onchain layer — Base Sepolia (planned).

- `wagmi` + `viem` client config (no OnchainKit — retired).
- Decision-log anchoring: hash each agent decision onchain.
- ERC-8004 agent identity registration.
- Chainlink NAV reads for portfolio valuation.

No custom contracts in scope for the scaffold — anchoring uses plain
transactions / existing registries only.

## Base Builder Code (ERC-8021 attribution)

- Code: `bc_30oszp1x` — see `builderCode.ts` (code + `DATA_SUFFIX`).
- Issued 6 Dec 2026 via the no-auth API `POST https://api.base.dev/v1/agents/builder-codes`
  for the agent wallet `0x45f2fF7449f091F8701D903d566D51F20C4Bc076`
  (owner of ERC-8004 agent #11054 on Base Sepolia).
- The daily decision-log anchor appends the suffix to its transaction data
  (see `~/workspace/base-stocks/onchain/anchor.mjs`); the batch hash stays
  the first 32 bytes of the input data.
- Live proof: anchor tx `0xfcdca118a85d667e1362dd5fe51eb68b88fd1fb238f4783c10825a92d9e6d414`
  (Base Sepolia block 68075966, success) — input = batch hash + suffix.
- The code is the first eligibility step for the Base Builder Grant Program
  (Season 2, up to $5,000); the grant application form asks for it.

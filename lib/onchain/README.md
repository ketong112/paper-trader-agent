# lib/onchain/

Onchain layer — Base Sepolia (planned).

- `wagmi` + `viem` client config (no OnchainKit — retired).
- Decision-log anchoring: hash each agent decision onchain.
- ERC-8004 agent identity registration.
- Chainlink NAV reads for portfolio valuation.

No custom contracts in scope for the scaffold — anchoring uses plain
transactions / existing registries only.

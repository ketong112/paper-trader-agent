/**
 * Base Builder Code for Paper Trader Agent.
 *
 * Issued by Base (no auth) via POST https://api.base.dev/v1/agents/builder-codes
 * for the agent wallet 0x45f2fF7449f091F8701D903d566D51F20C4Bc076
 * (owner of ERC-8004 agent #11054 on Base Sepolia), 6 Dec 2026.
 *
 * The code is appended to the agent's onchain transactions as an ERC-8021
 * data suffix so Base can attribute that activity back to this agent.
 * It is the first eligibility step for the Base Builder Grant Program
 * (Season 2, up to $5,000): the grant application form asks for this code.
 *
 * No contract changes are needed: the suffix rides on the tail of the
 * calldata and contracts ignore it. The daily decision-log anchor
 * (~/workspace/base-stocks/onchain/anchor.mjs) appends DATA_SUFFIX to its
 * transaction data; the batch hash stays the first 32 bytes, so existing
 * hash verification still reads the first 32 bytes of the input data.
 */
import { Attribution } from "ox/erc8021";

export const BUILDER_CODE = "bc_30oszp1x";

/** Agent wallet that owns ERC-8004 agent #11054 on Base Sepolia. */
export const BUILDER_WALLET =
  "0x45f2fF7449f091F8701D903d566D51F20C4Bc076";

/** ERC-8021 suffix for BUILDER_CODE, ready to append to transaction data. */
export const DATA_SUFFIX = Attribution.toDataSuffix({
  codes: [BUILDER_CODE],
});

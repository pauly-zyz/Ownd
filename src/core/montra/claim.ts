import { concatHex, encodeAbiParameters, type Address, type Hex, type PublicClient } from "viem";
import { CLAIM_SELECTOR, ERR_NOT_RECIPIENT } from "./constants";

/**
 * Creator fees accrue in Montra's hook (in HYPE) and are pulled by the fee recipient with
 * hook.claim(poolId, to). Confirmed on mainnet: the recipient's eth_call returns the claimable
 * amount; any other caller reverts with 0x586d3357.
 */
export function encodeClaim(poolId: Hex, to: Address): Hex {
  return concatHex([CLAIM_SELECTOR, encodeAbiParameters([{ type: "bytes32" }, { type: "address" }], [poolId, to])]);
}

export type ClaimableResult = { ok: true; amount: bigint } | { ok: false; error: "NOT_RECIPIENT" | "UNKNOWN"; detail?: string };

/** Read-only: simulate the claim from the recipient to learn how much HYPE is claimable. */
export async function readClaimable(
  client: Pick<PublicClient, "call">,
  hook: Address,
  poolId: Hex,
  recipient: Address,
): Promise<ClaimableResult> {
  try {
    const r = await client.call({ account: recipient, to: hook, data: encodeClaim(poolId, recipient) });
    return { ok: true, amount: r.data && r.data !== "0x" ? BigInt(r.data) : 0n };
  } catch (e) {
    const msg = String((e as { details?: string; message?: string }).details ?? (e as Error).message ?? "");
    if (msg.includes(ERR_NOT_RECIPIENT.slice(2))) return { ok: false, error: "NOT_RECIPIENT" };
    return { ok: false, error: "UNKNOWN", detail: msg.slice(0, 200) };
  }
}

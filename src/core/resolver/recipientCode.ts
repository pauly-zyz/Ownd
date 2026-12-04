import type { Address } from "viem";
import type { ChainProbe, VerificationSource } from "./types";

/**
 * Can this address claim creator fees from the Pons escrow on Robinhood Chain?
 * The escrow only pays `msg.sender` (`claim()`), so the recipient must be able to send a tx.
 *  - plain EOA: yes
 *  - EOA with an EIP-7702 delegation (smart-account wallets): yes — it still signs its own
 *    claim(); if the delegate rejects plain ETH transfers the owner can clear the delegation
 *  - contract: no (a contract that cannot call the escrow strands the fees permanently)
 */
export async function checkRecipient(chain: ChainProbe | undefined, address: Address, now: string): Promise<{ source: VerificationSource; reason: string | null }> {
  const label = "Fee recipient can claim on Robinhood Chain (EOA)";
  if (!chain) return { source: { kind: "chain_eoa", label, ok: false, detail: "not checked", checkedAt: now }, reason: "On-chain (EOA) check was not run." };
  try {
    const code = await chain.getCode(address);
    if (!code || code === "0x") return { source: { kind: "chain_eoa", label, ok: true, detail: "EOA (no bytecode)", checkedAt: now }, reason: null };
    if (/^0xef0100[0-9a-fA-F]{40}$/.test(code)) {
      return { source: { kind: "chain_eoa", label, ok: true, detail: `EOA with an EIP-7702 delegation (0x${code.slice(8, 14)}…) — it signs its own claim`, checkedAt: now }, reason: null };
    }
    const detail = `contract (${(code.length - 2) / 2} bytes)`;
    return { source: { kind: "chain_eoa", label, ok: false, detail, checkedAt: now }, reason: `Address is a contract on Robinhood Chain (${detail}); it might not be able to claim fees from the Pons escrow.` };
  } catch (e) {
    const detail = `check failed (${String((e as { shortMessage?: string }).shortMessage ?? (e as Error).message).split("\n")[0].slice(0, 80)})`;
    return { source: { kind: "chain_eoa", label, ok: false, detail, checkedAt: now }, reason: `On-chain check failed: ${detail}.` };
  }
}

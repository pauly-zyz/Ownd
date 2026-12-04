import type { Address } from "viem";
import type { ChainProbe, VerificationSource } from "./types";

/**
 * Can this address receive and claim creator fees on Elysium?
 *  - plain EOA: yes
 *  - EOA with an EIP-7702 delegation (smart-account wallets): yes — the owner still signs
 *    hook.claim(poolId, to) and can pass another `to` if the delegate rejects HYPE
 *  - contract: no (it could not call claim, fees would be stuck)
 */
export async function checkRecipient(chain: ChainProbe | undefined, address: Address, now: string): Promise<{ source: VerificationSource; reason: string | null }> {
  const label = "Fee recipient can claim on Elysium (EOA)";
  if (!chain) return { source: { kind: "chain_eoa", label, ok: false, detail: "not checked", checkedAt: now }, reason: "On-chain (EOA) check was not run." };
  try {
    const code = await chain.getCode(address);
    if (!code || code === "0x") return { source: { kind: "chain_eoa", label, ok: true, detail: "EOA (no bytecode)", checkedAt: now }, reason: null };
    if (/^0xef0100[0-9a-fA-F]{40}$/.test(code)) {
      return { source: { kind: "chain_eoa", label, ok: true, detail: `EOA with an EIP-7702 delegation (0x${code.slice(8, 14)}…) — claim to another address if needed`, checkedAt: now }, reason: null };
    }
    const detail = `contract (${(code.length - 2) / 2} bytes)`;
    return { source: { kind: "chain_eoa", label, ok: false, detail, checkedAt: now }, reason: `Address is a contract on Elysium (${detail}) and could not claim fees.` };
  } catch (e) {
    const detail = `check failed (${String((e as { shortMessage?: string }).shortMessage ?? (e as Error).message).split("\n")[0].slice(0, 80)})`;
    return { source: { kind: "chain_eoa", label, ok: false, detail, checkedAt: now }, reason: `On-chain check failed: ${detail}.` };
  }
}

import { getAddress, isAddress, verifyMessage, type Address, type Hex } from "viem";
import type { ChainProbe, ResolvedProfile, VerificationSource } from "./types";
import type { FomoIndexProfile } from "./fomoapi";
import { checkRecipient } from "./recipientCode";

/**
 * Fomo resolver — owner registration.
 *
 * Fomo has no public API: its backend (prod-api.fomo.family) requires a logged-in session, and
 * fomo.family's robots.txt disallows profile pages. Third-party "Fomo APIs" are intermediaries.
 * So Ownd never guesses a Fomo address. Instead the account owner registers: they connect the
 * EVM wallet of their Fomo account (exported from Privy) and sign a message binding @handle to
 * that address. The recipient is therefore controlled by the signer (fees can't be lost); the
 * handle link is self-attested and is labelled as such in the UI.
 */
export const FOMO_TOKENIZATION_ENABLED = true;
export const FOMO_REGISTRATION_TTL_MS = 15 * 60_000;

export function normalizeFomoHandle(input: string): string | null {
  const h = input.trim().replace(/^https?:\/\/(www\.)?fomo\.family\//i, "").replace(/^@/, "").replace(/[/?#].*$/, "").toLowerCase();
  return /^[a-z0-9_][a-z0-9_.]{1,31}$/.test(h) && !h.includes("..") ? h : null;
}

export function fomoProfileUrl(handle: string): string {
  return `https://fomo.family/@${handle}`;
}

export function buildFomoRegistrationMessage(p: { handle: string; address: Address; issuedAt: string }): string {
  return [
    "Ownd: register Fomo profile",
    "",
    "I own this Fomo account and this wallet is my Fomo account's EVM wallet.",
    "Creator fees of a community token for this profile may be routed to this address.",
    `Fomo handle: @${p.handle}`,
    `Address: ${p.address}`,
    `Issued At: ${p.issuedAt}`,
  ].join("\n");
}

export type FomoRegistrationError = "BAD_HANDLE" | "BAD_ADDRESS" | "EXPIRED" | "MESSAGE_MISMATCH" | "BAD_SIGNATURE";

export async function verifyFomoRegistration(input: {
  handle: string; address: string; message: string; signature: Hex; now?: number;
}): Promise<{ ok: true; handle: string; address: Address } | { ok: false; error: FomoRegistrationError }> {
  const handle = normalizeFomoHandle(input.handle);
  if (!handle) return { ok: false, error: "BAD_HANDLE" };
  if (!isAddress(input.address, { strict: false })) return { ok: false, error: "BAD_ADDRESS" };
  const address = getAddress(input.address);
  const m = input.message.match(/^Issued At: (.+)$/m);
  const issued = m ? Date.parse(m[1]) : NaN;
  if (!Number.isFinite(issued) || Math.abs((input.now ?? Date.now()) - issued) > FOMO_REGISTRATION_TTL_MS) return { ok: false, error: "EXPIRED" };
  if (buildFomoRegistrationMessage({ handle, address, issuedAt: m![1] }) !== input.message) return { ok: false, error: "MESSAGE_MISMATCH" };
  const ok = await verifyMessage({ address, message: input.message, signature: input.signature }).catch(() => false);
  return ok ? { ok: true, handle, address } : { ok: false, error: "BAD_SIGNATURE" };
}

/** Index wallets Ownd accepts without owner registration (owner-approved): holdings-verified or provider-claimed. */
export function fomoWalletUsable(index: FomoIndexProfile): boolean {
  return !!index.evm && (index.walletVerified || ["onchain-holdings", "provider-claimed", "cache"].includes(index.evidence ?? ""));
}

/** Was the EVM wallet itself matched to on-chain holdings? (The overall flag also covers the Solana wallet.) */
export function fomoEvmProven(index: FomoIndexProfile): boolean {
  return index.evidence === "onchain-holdings" || index.evidence === "cache" || (index.walletVerified && index.evidence !== "provider-claimed");
}

export interface FomoRegistration {
  handle: string;
  address: Address;
  signature: Hex;
  createdAt: string;
}

/**
 * Does the independent index contradict the registration? `null` index = no data (self-attested only).
 */
export function indexMatches(reg: { address: Address }, index: FomoIndexProfile | null): "match" | "mismatch" | "unknown" {
  if (!index?.evm) return "unknown";
  return index.evm.toLowerCase() === reg.address.toLowerCase() ? "match" : "mismatch";
}

/**
 * Resolve a Fomo profile: owner registration (required to tokenize) + optional independent index
 * (fomoapi.io) for display and cross-check + fresh EOA check on Robinhood Chain.
 */
export async function resolveFomo(
  handleInput: string,
  reg: FomoRegistration | null,
  chain?: ChainProbe,
  index: FomoIndexProfile | null = null,
): Promise<ResolvedProfile> {
  const handle = normalizeFomoHandle(handleInput) ?? handleInput;
  const now = new Date().toISOString();
  const base = {
    platform: "fomo" as const,
    profileId: handle,
    username: handle,
    avatarUrl: index?.avatarUrl ?? null,
    followers: index?.followers ?? null,
    xUsername: null,
    primaryWallet: handle,
    profileUrl: fomoProfileUrl(handle),
  };
  const sources: VerificationSource[] = [];
  const reasons: string[] = [];
  // 1) Owner registration (strongest): signature from the wallet, must match the index when known.
  if (reg) {
    sources.push({ kind: "fomo_owner_signature", label: "Owner signature from this address binding @handle", ok: true, detail: `signed ${reg.createdAt.slice(0, 10)}`, checkedAt: now });
    const m = indexMatches(reg, index);
    if (index?.evm) sources.push({ kind: "fomoapi_index", label: "fomoapi.io indexed wallet for @handle", ok: m === "match", detail: index.evm, checkedAt: now });
    if (m === "mismatch") reasons.push(`The registered address differs from the wallet the independent index lists for @${handle} (${index!.evm}).`);
    if (m === "unknown") sources.push({ kind: "fomo_handle_link", label: "Handle link is self-attested (no independent wallet record found)", ok: true, detail: "shown to buyers", checkedAt: now });
    const rc = await checkRecipient(chain, reg.address, now);
    sources.push(rc.source);
    if (rc.reason) reasons.push(rc.reason);
    const ok = reasons.length === 0;
    return { ...base, reportedEvmAddress: reg.address, level: ok ? "verified" : "unverified", evmAddress: ok ? reg.address : null, sources, reasons };
  }
  // 2) No registration: use the wallet fomoapi.io indexed for this handle, when it reports it as
  //    verified from on-chain holdings (owner-approved policy relaxation of rule 1).
  if (index?.evm && fomoWalletUsable(index)) {
    const claimed = !fomoEvmProven(index);
    sources.push({
      kind: "fomoapi_index",
      label: claimed ? "Wallet reported by Fomo's data provider (via fomoapi.io) — NOT matched to on-chain positions" : "fomoapi.io indexed wallet (matched to on-chain holdings)",
      ok: true,
      detail: `${index.evm}${index.evidence ? ` · evidence: ${index.evidence}` : ""}`,
      checkedAt: now,
    });
    const rc = await checkRecipient(chain, index.evm, now);
    sources.push(rc.source);
    if (rc.reason) reasons.push(rc.reason);
    const ok = reasons.length === 0;
    return { ...base, reportedEvmAddress: index.evm, level: ok ? "verified" : "unverified", evmAddress: ok ? index.evm : null, sources, reasons };
  }
  if (index?.evm) sources.push({ kind: "fomoapi_index", label: "fomoapi.io indexed wallet for @handle", ok: false, detail: `${index.evm} (not verified by the index)`, checkedAt: now });
  sources.push({ kind: "fomo_owner_signature", label: "Owner signature from the Fomo account's EVM wallet", ok: false, detail: "not registered yet", checkedAt: now });
  reasons.push("No verified EVM wallet is known for this Fomo profile yet. The owner can register it to enable tokenization.");
  return { ...base, reportedEvmAddress: index?.evm ?? null, level: "unverified", evmAddress: null, sources, reasons };
}

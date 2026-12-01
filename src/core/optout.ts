import { verifyMessage, type Address, type Hex } from "viem";
import type { Platform } from "./resolver/types";

export const OPT_OUT_TTL_MS = 15 * 60_000;

export function buildOptOutMessage(p: { platform: Platform; profileId: string; username: string; address: Address; issuedAt: string }) {
  return [
    "Ownd opt-out request",
    "",
    "Saya pemilik akun ini dan meminta Ownd menyembunyikan token profil saya serta menolak tokenisasi baru.",
    `Platform: ${p.platform}`,
    `Profile ID: ${p.profileId}`,
    `Handle: ${p.username}`,
    `Address: ${p.address}`,
    `Issued At: ${p.issuedAt}`,
  ].join("\n");
}

export type OptOutError = "EXPIRED" | "MESSAGE_MISMATCH" | "BAD_SIGNATURE";

/** Verify an opt-out: fresh, bound to exactly this profile + address, signed by that address. */
export async function verifyOptOut(input: {
  platform: Platform; profileId: string; username: string; address: Address; message: string; signature: Hex; now?: number;
}): Promise<{ ok: true } | { ok: false; error: OptOutError }> {
  const m = input.message.match(/^Issued At: (.+)$/m);
  const issued = m ? Date.parse(m[1]) : NaN;
  const now = input.now ?? Date.now();
  if (!Number.isFinite(issued) || Math.abs(now - issued) > OPT_OUT_TTL_MS) return { ok: false, error: "EXPIRED" };
  const expected = buildOptOutMessage({ platform: input.platform, profileId: input.profileId, username: input.username, address: input.address, issuedAt: m![1] });
  if (expected !== input.message) return { ok: false, error: "MESSAGE_MISMATCH" };
  const ok = await verifyMessage({ address: input.address, message: input.message, signature: input.signature }).catch(() => false);
  return ok ? { ok: true } : { ok: false, error: "BAD_SIGNATURE" };
}

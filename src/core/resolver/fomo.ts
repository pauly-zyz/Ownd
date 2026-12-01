import type { ResolvedProfile } from "./types";

/**
 * Fomo resolver — READ-ONLY in the MVP (approved decision).
 *
 * No official Fomo API exposing a profile -> EVM address mapping was found. Third-party
 * "Fomo APIs" are intermediaries and do not meet rule 1. Until an official source exists,
 * every Fomo profile resolves as "unverified" and tokenization is refused.
 */
export const FOMO_TOKENIZATION_ENABLED = false;

export function resolveFomoUnverified(profileId: string, username?: string): ResolvedProfile {
  return {
    platform: "fomo",
    profileId,
    username: username ?? profileId,
    avatarUrl: null,
    followers: null,
    xUsername: null,
    primaryWallet: null,
    reportedEvmAddress: null,
    profileUrl: null,
    level: "unverified",
    evmAddress: null,
    sources: [
      {
        kind: "fomo_official",
        label: "Sumber resmi Fomo untuk alamat EVM",
        ok: false,
        detail: "Belum tersedia — Fomo hanya read-only di Ownd.",
        checkedAt: new Date().toISOString(),
      },
    ],
    reasons: ["Belum ada sumber resmi Fomo untuk memverifikasi alamat EVM. Tokenisasi profil Fomo dinonaktifkan."],
  };
}

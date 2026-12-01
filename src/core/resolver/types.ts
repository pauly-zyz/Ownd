import type { Address } from "viem";

export type Platform = "pumpfun" | "fomo";

export type VerificationLevel = "verified" | "unverified";

export interface VerificationSource {
  /** Machine id, e.g. "pumpfun_api", "pumpfun_roundtrip", "chain_eoa". */
  kind: string;
  /** Human-readable description shown in the UI. */
  label: string;
  ok: boolean;
  url?: string;
  detail?: string;
  checkedAt: string;
}

export interface ProfileSummary {
  platform: Platform;
  /** Stable id on the platform (pump.fun: userId UUID). */
  profileId: string;
  username: string;
  avatarUrl: string | null;
  followers: number | null;
  xUsername: string | null;
  /** Primary wallet on the platform (pump.fun: Solana address). */
  primaryWallet: string | null;
  /** EVM address as reported by the source; NOT yet verified. */
  reportedEvmAddress: Address | null;
  profileUrl: string | null;
}

export interface ResolvedProfile extends ProfileSummary {
  level: VerificationLevel;
  /** Only set when level === "verified". This is the ONLY address allowed as fee recipient. */
  evmAddress: Address | null;
  sources: VerificationSource[];
  /** Why the profile could not be verified (empty when verified). */
  reasons: string[];
}

export interface ChainProbe {
  /** Returns bytecode at address ("0x" or undefined for EOAs). */
  getCode(address: Address): Promise<string | undefined>;
}

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

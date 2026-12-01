import { concatHex, decodeAbiParameters, encodeAbiParameters, getAddress, isAddress, zeroAddress, type Address, type Hex } from "viem";
import { buildDescription, containsBrand, UNOFFICIAL_LABEL } from "../branding";
import type { ResolvedProfile } from "../resolver/types";
import { BPS_DENOMINATOR, configIdForTier, LAUNCH_SELECTOR, TOTAL_SUPPLY } from "./constants";

/**
 * ABI of the factory launch argument, reverse-engineered (field names are ours). Validated by
 * decoding 74/74 real mainnet launches and by launching on a mainnet fork (event feeRecipient
 * == recipients[0]). `bytes` vs `string` and `string[5]` vs tuple encode identically.
 */
export const LAUNCH_PARAMS_ABI = [
  {
    name: "p",
    type: "tuple",
    components: [
      { name: "name", type: "string" },
      { name: "symbol", type: "string" },
      { name: "metadataURI", type: "bytes" },
      {
        name: "meta",
        type: "tuple",
        components: [
          { name: "image", type: "string" },
          { name: "description", type: "string" },
          { name: "socials", type: "string[5]" },
        ],
      },
      { name: "configId", type: "uint256" },
      { name: "totalSupply", type: "uint256" },
      { name: "salt", type: "bytes32" },
      { name: "recipients", type: "address[]" },
      { name: "bps", type: "uint256[]" },
      { name: "initialBuyHype", type: "uint256" },
      { name: "minTokensOut", type: "uint256" },
      { name: "r0", type: "uint256" },
      { name: "r1", type: "uint256" },
      { name: "r2", type: "uint256" },
      { name: "r3", type: "uint256" },
    ],
  },
] as const;

export interface LaunchParams {
  name: string;
  symbol: string;
  metadataURI: Hex;
  meta: { image: string; description: string; socials: readonly [string, string, string, string, string] };
  configId: bigint;
  totalSupply: bigint;
  salt: Hex;
  recipients: readonly Address[];
  bps: readonly bigint[];
  initialBuyHype: bigint;
  minTokensOut: bigint;
  r0: bigint;
  r1: bigint;
  r2: bigint;
  r3: bigint;
}

export class LaunchGuardError extends Error {
  constructor(public code: LaunchGuardCode, message: string) {
    super(message);
    this.name = "LaunchGuardError";
  }
}
export type LaunchGuardCode =
  | "UNVERIFIED_RECIPIENT"
  | "RECIPIENT_MISMATCH"
  | "INVALID_RECIPIENT"
  | "ALREADY_TOKENIZED"
  | "OPTED_OUT"
  | "PLATFORM_DISABLED"
  | "INVALID_TIER"
  | "INVALID_NAME"
  | "INVALID_SYMBOL"
  | "BRANDING"
  | "INVALID_AMOUNT"
  | "CALLDATA_MISMATCH";

export interface DuplicateCheck {
  /** Tokens already linked to this profile (Ownd DB) or paying fees to its address (on-chain). */
  existing: Array<{ token: Address; source: "ownd" | "onchain" | "imitation" }>;
  optedOut: boolean;
}

export interface BuildLaunchInput {
  profile: ResolvedProfile;
  /** Recipient the user saw in the preview; must equal profile.evmAddress. */
  recipient: Address;
  tierPct: number;
  name: string;
  symbol: string;
  image?: string;
  initialBuyHype?: bigint;
  minTokensOut?: bigint;
  salt: Hex;
  duplicates: DuplicateCheck;
  /** Platforms allowed to tokenize (Fomo is read-only in MVP). */
  enabledPlatforms?: ReadonlyArray<ResolvedProfile["platform"]>;
}

export const NAME_MAX = 32;
export const SYMBOL_MAX = 10;
const MAX_INITIAL_BUY = 10n ** 21n; // 1000 HYPE sanity cap

export function sanitizeSymbol(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, SYMBOL_MAX);
}

/** Suggest a neutral name/symbol from the handle (user may edit). */
export function suggestTokenIdentity(username: string): { name: string; symbol: string } {
  const clean = username.replace(/[^\p{L}\p{N}_ .-]/gu, "").trim() || "Profile";
  return { name: clean.slice(0, NAME_MAX), symbol: sanitizeSymbol(clean) || "OWND" };
}

/**
 * Build launch params with every hard rule enforced. Throws LaunchGuardError on any violation.
 * This is the only code path that produces launch calldata.
 */
export function buildLaunchParams(input: BuildLaunchInput): LaunchParams {
  const { profile } = input;
  const enabled = input.enabledPlatforms ?? ["pumpfun"];
  if (!enabled.includes(profile.platform)) {
    throw new LaunchGuardError("PLATFORM_DISABLED", `Tokenisasi untuk platform ${profile.platform} belum diaktifkan.`);
  }
  // Rule 1: verified recipient only.
  if (profile.level !== "verified" || !profile.evmAddress) {
    throw new LaunchGuardError("UNVERIFIED_RECIPIENT", "Alamat penerima belum terverifikasi. Launch ditolak.");
  }
  if (!isAddress(input.recipient, { strict: false }) || input.recipient.toLowerCase() === zeroAddress) {
    throw new LaunchGuardError("INVALID_RECIPIENT", "Alamat penerima tidak valid.");
  }
  if (getAddress(input.recipient) !== getAddress(profile.evmAddress)) {
    throw new LaunchGuardError("RECIPIENT_MISMATCH", "Alamat penerima tidak sama dengan alamat terverifikasi profil.");
  }
  // Opt-out + Rule 2: one profile = one token.
  if (input.duplicates.optedOut) {
    throw new LaunchGuardError("OPTED_OUT", "Pemilik akun telah memilih opt-out. Profil ini tidak bisa di-tokenize.");
  }
  if (input.duplicates.existing.length > 0) {
    const e = input.duplicates.existing[0];
    throw new LaunchGuardError("ALREADY_TOKENIZED", `Profil ini sudah punya token (${e.token}, sumber: ${e.source}).`);
  }
  const configId = (() => {
    try {
      return configIdForTier(input.tierPct);
    } catch (e) {
      throw new LaunchGuardError("INVALID_TIER", (e as Error).message);
    }
  })();

  const name = input.name.trim();
  if (!name || [...name].length > NAME_MAX) throw new LaunchGuardError("INVALID_NAME", `Nama token wajib 1–${NAME_MAX} karakter.`);
  const symbol = input.symbol.trim();
  if (!/^[A-Z0-9]{1,10}$/.test(symbol)) throw new LaunchGuardError("INVALID_SYMBOL", "Ticker wajib 1–10 karakter A–Z/0–9.");
  // Rule 3: no platform branding in name/symbol.
  if (containsBrand(name) || containsBrand(symbol)) {
    throw new LaunchGuardError("BRANDING", "Nama/ticker tidak boleh memakai nama atau merek Fomo/pump.fun.");
  }

  const initialBuyHype = input.initialBuyHype ?? 0n;
  const minTokensOut = input.minTokensOut ?? 0n;
  if (initialBuyHype < 0n || initialBuyHype > MAX_INITIAL_BUY || minTokensOut < 0n) {
    throw new LaunchGuardError("INVALID_AMOUNT", "Jumlah initial buy tidak valid.");
  }
  if (!/^0x[0-9a-fA-F]{64}$/.test(input.salt)) throw new LaunchGuardError("INVALID_AMOUNT", "Salt tidak valid.");

  const description = buildDescription({ username: profile.username, platform: profile.platform });
  if (!description.startsWith(UNOFFICIAL_LABEL)) throw new Error("invariant: unofficial label missing");

  return {
    name,
    symbol,
    metadataURI: "0x",
    meta: {
      image: input.image ?? "",
      description,
      socials: ["", "", "", "", profile.profileUrl ?? ""],
    },
    configId,
    totalSupply: TOTAL_SUPPLY,
    salt: input.salt,
    recipients: [getAddress(profile.evmAddress)],
    bps: [BPS_DENOMINATOR],
    initialBuyHype,
    minTokensOut,
    r0: 0n,
    r1: 0n,
    r2: 0n,
    r3: 0n,
  };
}

export function encodeLaunchCalldata(p: LaunchParams): Hex {
  return concatHex([LAUNCH_SELECTOR, encodeAbiParameters(LAUNCH_PARAMS_ABI, [p])]);
}

export function decodeLaunchCalldata(data: Hex): LaunchParams {
  if (data.slice(0, 10).toLowerCase() !== LAUNCH_SELECTOR) throw new Error("Not a Montra launch call");
  const [p] = decodeAbiParameters(LAUNCH_PARAMS_ABI, `0x${data.slice(10)}`);
  return p as unknown as LaunchParams;
}

/**
 * Last line of defence before signing: decode the exact calldata and check the fee route.
 */
export function assertCalldataRoutesTo(data: Hex, recipient: Address, value: bigint): LaunchParams {
  const p = decodeLaunchCalldata(data);
  const ok =
    p.recipients.length === 1 &&
    getAddress(p.recipients[0]) === getAddress(recipient) &&
    p.bps.length === 1 &&
    p.bps[0] === BPS_DENOMINATOR &&
    p.initialBuyHype === value &&
    p.meta.description.startsWith(UNOFFICIAL_LABEL);
  if (!ok) throw new LaunchGuardError("CALLDATA_MISMATCH", "Calldata launch tidak merutekan fee ke alamat terverifikasi.");
  return p;
}

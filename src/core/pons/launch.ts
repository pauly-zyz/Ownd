import { decodeFunctionData, encodeFunctionData, getAddress, isAddress, zeroAddress, type Address, type Hex } from "viem";
import { buildDescription, COMMUNITY_LABEL, containsBrand, NOT_ENDORSED } from "../branding";
import type { ResolvedProfile } from "../resolver/types";
import { factoryAbi, launchAndBuyAbi } from "./abis";
import { creatorTaxBpsForTier, LAUNCH_CONFIG_ID, MAX_CREATOR_TAX_BPS, PAIR_ETH, type PonsAddresses } from "./constants";

export interface TokenParams {
  name: string;
  symbol: string;
  logo: string;
  description: string;
  socials: { twitter: string; telegram: string; discord: string; website: string; farcaster: string };
  creatorFeeRecipient: Address;
  creatorTaxBps: number;
  buybackEnabled: boolean;
  expectedEconomics: Hex;
  salt: Hex;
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
  /** Tokens already linked to this profile (Ownd DB) or paying creator fees to its address (on-chain). */
  existing: Array<{ token: Address; source: "ownd" | "onchain" | "imitation" }>;
  optedOut: boolean;
  /** Same-name / same-avatar tokens that do NOT pay this profile. Shown as a warning, never blocking. */
  similar?: Array<{ token: Address; name: string | null; symbol: string | null }>;
}

export interface BuildLaunchInput {
  profile: ResolvedProfile;
  /** Recipient the user saw in the preview; must equal profile.evmAddress. */
  recipient: Address;
  tierPct: number;
  name: string;
  symbol: string;
  image?: string;
  salt: Hex;
  /** previewLaunchEconomics(0, ETH), read right before launching (pins the launch terms). */
  expectedEconomics: Hex;
  duplicates: DuplicateCheck;
  enabledPlatforms?: ReadonlyArray<ResolvedProfile["platform"]>;
}

export const NAME_MAX = 32;
export const SYMBOL_MAX = 10;
const LOGO_MAX_BYTES = 512;
const MAX_INITIAL_BUY = 50n * 10n ** 18n; // 50 ETH sanity cap

export function sanitizeSymbol(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, SYMBOL_MAX);
}

/** Suggest a neutral name/symbol from the handle (user may edit). */
export function suggestTokenIdentity(username: string): { name: string; symbol: string } {
  const clean = username.replace(/[^\p{L}\p{N}_ .-]/gu, "").trim() || "Profile";
  return { name: clean.slice(0, NAME_MAX), symbol: sanitizeSymbol(clean) || "OWND" };
}

const utf8Len = (s: string) => new TextEncoder().encode(s).length;

/**
 * Build Pons TokenParams with every hard rule enforced. Throws LaunchGuardError on any violation.
 * This is the only code path that produces launch calldata.
 */
export function buildTokenParams(input: BuildLaunchInput): TokenParams {
  const { profile } = input;
  const enabled = input.enabledPlatforms ?? ["pumpfun"];
  if (!enabled.includes(profile.platform)) {
    throw new LaunchGuardError("PLATFORM_DISABLED", `Tokenization for ${profile.platform} is not enabled.`);
  }
  // Rule 1: verified recipient only.
  if (profile.level !== "verified" || !profile.evmAddress) {
    throw new LaunchGuardError("UNVERIFIED_RECIPIENT", "The recipient address is not verified. Launch refused.");
  }
  if (!isAddress(input.recipient, { strict: false }) || input.recipient.toLowerCase() === zeroAddress) {
    throw new LaunchGuardError("INVALID_RECIPIENT", "Invalid recipient address.");
  }
  if (getAddress(input.recipient) !== getAddress(profile.evmAddress)) {
    throw new LaunchGuardError("RECIPIENT_MISMATCH", "The recipient does not match the profile's verified address.");
  }
  // Opt-out + Rule 2: one profile = one token.
  if (input.duplicates.optedOut) {
    throw new LaunchGuardError("OPTED_OUT", "The account owner opted out. This profile cannot be tokenized.");
  }
  if (input.duplicates.existing.length > 0) {
    const e = input.duplicates.existing[0];
    throw new LaunchGuardError("ALREADY_TOKENIZED", `This profile already has a token (${e.token}, source: ${e.source}).`);
  }
  let creatorTaxBps: number;
  try {
    creatorTaxBps = creatorTaxBpsForTier(input.tierPct);
  } catch (e) {
    throw new LaunchGuardError("INVALID_TIER", (e as Error).message);
  }

  const name = input.name.trim();
  if (!name || [...name].length > NAME_MAX) throw new LaunchGuardError("INVALID_NAME", `Token name must be 1–${NAME_MAX} characters.`);
  const symbol = input.symbol.trim();
  if (!/^[A-Z0-9]{1,10}$/.test(symbol)) throw new LaunchGuardError("INVALID_SYMBOL", "Ticker must be 1–10 characters A–Z/0–9.");
  // Rule 3: no platform branding in name/symbol.
  if (containsBrand(name) || containsBrand(symbol)) {
    throw new LaunchGuardError("BRANDING", "Name/ticker must not use the Fomo or pump.fun name or brand.");
  }
  if (!/^0x[0-9a-fA-F]{64}$/.test(input.salt)) throw new LaunchGuardError("INVALID_AMOUNT", "Invalid salt.");
  if (!/^0x[0-9a-fA-F]{64}$/.test(input.expectedEconomics)) throw new LaunchGuardError("INVALID_AMOUNT", "Invalid launch terms.");

  const description = buildDescription({ username: profile.username, platform: profile.platform });
  if (!description.startsWith(COMMUNITY_LABEL) || !description.includes(NOT_ENDORSED)) throw new Error("invariant: community / non-endorsement statement missing");
  const logo = input.image && /^https:\/\//.test(input.image) && utf8Len(input.image) <= LOGO_MAX_BYTES ? input.image : "";
  const website = profile.profileUrl && utf8Len(profile.profileUrl) <= 256 ? profile.profileUrl : "";

  return {
    name,
    symbol,
    logo,
    description,
    socials: { twitter: "", telegram: "", discord: "", website, farcaster: "" },
    creatorFeeRecipient: getAddress(profile.evmAddress),
    creatorTaxBps,
    buybackEnabled: false, // owner receives fees in ETH, nothing locked in a vest
    expectedEconomics: input.expectedEconomics,
    salt: input.salt,
  };
}

export interface LaunchTx {
  to: Address;
  data: Hex;
  value: bigint;
}

/**
 * Encode the launch. Without an opening buy: factory.launchToken(params, 0, ETH) with exactly
 * launchFee. With one: launchAndBuy(...) so the launch and buy land atomically (no sniping gap).
 */
export function encodeLaunchTx(o: {
  params: TokenParams;
  addresses: Pick<PonsAddresses, "factory" | "launchAndBuy">;
  launchFee: bigint;
  initialBuyWei?: bigint;
  minTokensOut?: bigint;
  /** Wallet that signs the launch; receives the opening buy. Required when initialBuyWei > 0. */
  launcher?: Address;
}): LaunchTx {
  const buy = o.initialBuyWei ?? 0n;
  if (buy < 0n || buy > MAX_INITIAL_BUY || (o.minTokensOut ?? 0n) < 0n) throw new LaunchGuardError("INVALID_AMOUNT", "Invalid initial buy amount.");
  const params = toAbi(o.params);
  if (buy === 0n) {
    return { to: o.addresses.factory, value: o.launchFee, data: encodeFunctionData({ abi: factoryAbi, functionName: "launchToken", args: [params, LAUNCH_CONFIG_ID, PAIR_ETH] }) };
  }
  if (!o.launcher || !isAddress(o.launcher, { strict: false })) throw new LaunchGuardError("INVALID_AMOUNT", "Connect the launching wallet to add an initial buy.");
  return {
    to: o.addresses.launchAndBuy,
    value: o.launchFee + buy,
    data: encodeFunctionData({ abi: launchAndBuyAbi, functionName: "launchAndBuy", args: [params, LAUNCH_CONFIG_ID, PAIR_ETH, buy, o.minTokensOut ?? 0n, getAddress(o.launcher), []] }),
  };
}

function toAbi(p: TokenParams) {
  return { ...p, creatorTaxBps: p.creatorTaxBps, socials: { ...p.socials } };
}

export interface DecodedLaunch {
  via: "factory" | "launchAndBuy";
  params: TokenParams;
  launchConfigId: bigint;
  pairToken: Address;
  quoteIn: bigint;
  minTokensOut: bigint;
  buyRecipient: Address | null;
  exemptions: readonly Address[];
}

export function decodeLaunchTx(to: Address, data: Hex, addresses: Pick<PonsAddresses, "factory" | "launchAndBuy">): DecodedLaunch {
  if (getAddress(to) === getAddress(addresses.factory)) {
    const d = decodeFunctionData({ abi: factoryAbi, data });
    if (d.functionName !== "launchToken") throw new Error("Not a launchToken call");
    const [params, cfg, pair] = d.args as unknown as [TokenParams, bigint, Address];
    return { via: "factory", params, launchConfigId: cfg, pairToken: pair, quoteIn: 0n, minTokensOut: 0n, buyRecipient: null, exemptions: [] };
  }
  if (getAddress(to) === getAddress(addresses.launchAndBuy)) {
    const d = decodeFunctionData({ abi: launchAndBuyAbi, data });
    const [params, cfg, pair, quoteIn, minOut, rcpt, ex] = d.args as unknown as [TokenParams, bigint, Address, bigint, bigint, Address, readonly Address[]];
    return { via: "launchAndBuy", params, launchConfigId: cfg, pairToken: pair, quoteIn, minTokensOut: minOut, buyRecipient: rcpt, exemptions: ex };
  }
  throw new Error("Transaction is not sent to the Pons factory or launch-and-buy router");
}

/**
 * Last line of defence before signing (client) and after submission (server): decode the exact
 * calldata and check where creator fees go and what is paid.
 */
export function assertLaunchRoutesTo(
  tx: { to: Address; data: Hex; value: bigint },
  o: { recipient: Address; launchFee: bigint; addresses: Pick<PonsAddresses, "factory" | "launchAndBuy">; tierPct?: number; launcher?: Address },
): DecodedLaunch {
  let d: DecodedLaunch;
  try {
    d = decodeLaunchTx(tx.to, tx.data, o.addresses);
  } catch (e) {
    throw new LaunchGuardError("CALLDATA_MISMATCH", (e as Error).message);
  }
  const p = d.params;
  const ok =
    getAddress(p.creatorFeeRecipient) === getAddress(o.recipient) &&
    d.pairToken.toLowerCase() === PAIR_ETH &&
    d.launchConfigId === LAUNCH_CONFIG_ID &&
    d.exemptions.length === 0 &&
    p.buybackEnabled === false &&
    Number(p.creatorTaxBps) <= MAX_CREATOR_TAX_BPS &&
    (o.tierPct === undefined || Number(p.creatorTaxBps) === o.tierPct * 100) &&
    tx.value === o.launchFee + d.quoteIn &&
    (d.via === "factory" ? d.quoteIn === 0n : d.quoteIn > 0n && (!o.launcher || getAddress(d.buyRecipient!) === getAddress(o.launcher))) &&
    p.description.startsWith(COMMUNITY_LABEL) &&
    p.description.includes(NOT_ENDORSED);
  if (!ok) throw new LaunchGuardError("CALLDATA_MISMATCH", "Launch calldata does not route creator fees to the verified address.");
  return d;
}

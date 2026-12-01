/**
 * Montra on Elysium. Contracts are NOT source-verified; everything here was reverse-engineered
 * from on-chain transactions and confirmed on a local mainnet fork (see docs/phase0-report.md
 * and docs/montra-integration.md). Re-verify if Montra upgrades the factory proxy.
 */
import type { Address, Hex } from "viem";

/** Address book (Ownable2Step). Emits `AddressSet(bytes32 key, address old, address new)`-like events. */
export const MONTRA_REGISTRY: Address = "0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7";
export const REGISTRY_SET_TOPIC: Hex = "0x9ef0e8c8e52743bb38b83b17d9429141d494b8041ca6d616a6c77cebae9cd8b7";

/** Fallbacks used only if registry lookup fails (values read from the registry on 2026-12-01). */
export const MONTRA_MAINNET_DEFAULTS = {
  factory: "0x38d3ef3a06d18fa3286fb5deafe611be725fcd15",
  hook: "0x6b1216a40b65c83e9c9e18a562c446697b8cf8ec",
  poolManager: "0xe2e105d3f7209a9da11f83ccf3e7398a753823f1",
  universalRouter: "0xa13f7611115752deb2b13813bdde16a5073e4b45",
  permit2: "0x000000000022d473030f116ddee9f6b43ac78ba3",
  quoter: "0x379f556c5a748bd7cc9baf0f7a344094ac1814f5",
} as const satisfies Record<string, Address>;

/** Launch function selector on the factory (function name unknown; ABI encoding confirmed). */
export const LAUNCH_SELECTOR: Hex = "0x579ba2d5";
/** Launch event emitted by the factory: topics = [sig, token, creator, poolId]. */
export const LAUNCH_EVENT_TOPIC: Hex = "0x4961817ce3ab7655aeb0a1693c07f08a5b793c56901461b33bb3753758244c6f";
/** Hook: claim(bytes32 poolId, address to) -> uint256. Only the fee recipient may call it. */
export const CLAIM_SELECTOR: Hex = "0x96c144f0";
/** Revert selector when caller is not the pool's fee recipient. */
export const ERR_NOT_RECIPIENT: Hex = "0x586d3357";

/** Uniswap v4 pool params used by every Montra pool. */
export const MONTRA_POOL_FEE = 0x800000; // dynamic fee flag
export const MONTRA_TICK_SPACING = 200;
export const POOLS_SLOT = 6n; // PoolManager StateLibrary

export const TOTAL_SUPPLY = 10n ** 27n; // 1,000,000,000 * 1e18 (every observed launch)
export const BPS_DENOMINATOR = 10_000n;
export const MONTRA_PROTOCOL_FEE_PCT = 0.4;

export type FeeTierPct = 1 | 2 | 3 | 5 | 10;

/**
 * configId -> fee tier. Confirmed on fork against the real hook (quote = HYPE, no anti-snipe):
 * 0=1%, 1=2%, 2=3%, 3=5%, 4=10%. (configId = tier + 5*antiSnipeLevel; >=512 uses MONTRA quote.)
 */
export const FEE_TIERS: ReadonlyArray<{ pct: FeeTierPct; configId: bigint; isDefault?: boolean }> = [
  { pct: 1, configId: 0n, isDefault: true },
  { pct: 2, configId: 1n },
  { pct: 3, configId: 2n },
  { pct: 5, configId: 3n },
  { pct: 10, configId: 4n },
];

export function configIdForTier(pct: number): bigint {
  const t = FEE_TIERS.find((x) => x.pct === pct);
  if (!t) throw new Error(`Unsupported fee tier ${pct}%. Allowed: ${FEE_TIERS.map((x) => x.pct).join(", ")}`);
  return t.configId;
}

export function tierForConfigId(id: bigint): FeeTierPct | undefined {
  return FEE_TIERS.find((x) => x.configId === id)?.pct;
}

/** Creator side before Montra's LP slice activates: tier - 0.4%. */
export function creatorSharePct(pct: number): number {
  return Math.round((pct - MONTRA_PROTOCOL_FEE_PCT) * 100) / 100;
}

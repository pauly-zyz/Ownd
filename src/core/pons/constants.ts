/**
 * Pons v2 on Robinhood Chain (4663). Addresses from the official docs
 * (docs.ponsfamily.com/developers/contracts) and checked on chain: every function used here was
 * found in the deployed bytecode and read live (2026-12-04). None of these contracts is a proxy.
 */
import type { Address, Hex } from "viem";

export const PONS_V2 = {
  factory: "0x7eD598BcEf8bd9Edd8C97A195C6d13f40801EC7e",
  hook: "0xE5e702641Ea86F4ae6cC3cDaeD2B886f976Be044",
  escrow: "0xd3AFEB2a57f70eF218Aa82451c51B2fb0416Ac9e",
  launchAndBuy: "0xe33E9E479dF8802cb0866d5d05258bEc4cF62948",
  sweepOperator: "0xa1018c1D9655292A2dE0F7dEa9a0F848EaA8cA83",
  poolManager: "0x8366a39CC670B4001A1121B8F6A443A643e40951",
  universalRouter: "0x8876789976dEcBfCbBbe364623C63652db8C0904",
  quoter: "0xe202BB8dd524eE9C5E679e5B5809f7A373a982Ef",
  stateView: "0xF3334192D15450CdD385c8B70e03f9A6bD9E673b",
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
} as const satisfies Record<string, Address>;
export type PonsAddresses = { -readonly [K in keyof typeof PONS_V2]: Address };

/**
 * Factories whose launches count for rule 2 (one profile = one token). The archived v2 stack
 * emits the same TokenLaunched event (1,044 launches, launching disabled). The "legacy" v2 stack
 * never emitted it; v1 (Uniswap v3) tokens are a different system and are not indexed.
 */
export const PONS_FACTORIES: ReadonlyArray<{ stack: "v2" | "v2-archived"; factory: Address; startBlock: bigint }> = [
  { stack: "v2-archived", factory: "0x7E1EAbd52Ae29598e6483F72dCf1a70b14284dB8", startBlock: 24_300_000n },
  { stack: "v2", factory: PONS_V2.factory, startBlock: 27_000_000n },
];
/** First block worth scanning (just before the archived stack's first launch, 24,364,906). */
export const PONS_START_BLOCK = 24_300_000n;

export const TOKEN_LAUNCHED_TOPIC: Hex = "0x8d4aad4953d0ca700d468f3753aa14432d1b35b43ec6409f051fb6aa43a89607";
export const CREATOR_FEE_RECIPIENT_UPDATED_TOPIC: Hex = "0x308c390ed1ab5873392818e036cabdf408bc8ad042fbaead3108954ff75ba980";
export const CURVE_BUY_TOPIC: Hex = "0xec36bf571f136799e8dc0b0b8bea4b04d8bd3d43de838aab0d5fc21d4cbfc455";
export const CURVE_SELL_TOPIC: Hex = "0x8113d738abdcb6b38357e9d53a54a7157861a09031b453651f0fe7fe151f59df";
export const FEES_SWEPT_TOPIC: Hex = "0x9f4cd7c4ed99d08a797804560c9c5d71d2cf7e101f2e3b5e7d1ca8a24c370e4f";
export const POOL_FEES_SWEPT_TOPIC: Hex = "0x2f3c43579b9064b6f28edcf41608f3815792d274a56afe024359703cb4ea9b30";
export const ESCROW_CLAIMED_TOPIC: Hex = "0xd8138f8a3f377c5259ca548e70e4c2de94f129f5a11036a15b69513cba2b426a";
/** Uniswap v4 PoolManager Swap(bytes32 indexed id, address indexed sender, int128, int128, uint160, uint128, int24, uint24). */
export const V4_SWAP_TOPIC: Hex = "0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f";

/** Launch config 0 (the only one): 1B supply, 1% curve fee, graduated pool fee 0 / tick spacing 200. */
export const LAUNCH_CONFIG_ID = 0n;
export const TOTAL_SUPPLY = 10n ** 27n;
export const POOL_FEE = 0;
export const TICK_SPACING = 200;
/** Pair asset: native ETH only (zero address). */
export const PAIR_ETH: Address = "0x0000000000000000000000000000000000000000";

/** Every trade pays 1%; Pons keeps 30% of it, the creator fee recipient gets 70% (= 0.70% of volume). */
export const BASE_FEE_PCT = 1;
export const PROTOCOL_SHARE_OF_BASE = 0.3;
export const OWNER_BASE_PCT = 0.7;
export const MAX_CREATOR_TAX_BPS = 1000;

/**
 * Fee tiers offered by Ownd = Pons' optional creator tax (on top of the 1% base fee, 100% to the
 * creator fee recipient). The account owner earns 0.70% + tax of every trade.
 */
export type FeeTierPct = 0 | 1 | 2 | 3 | 5 | 10;
export const FEE_TIERS: ReadonlyArray<{ pct: FeeTierPct; isDefault?: boolean }> = [
  { pct: 0 },
  { pct: 1 },
  { pct: 2, isDefault: true },
  { pct: 3 },
  { pct: 5 },
  { pct: 10 },
];

export function creatorTaxBpsForTier(pct: number): number {
  const t = FEE_TIERS.find((x) => x.pct === pct);
  if (!t) throw new Error(`Unsupported creator tax ${pct}%. Allowed: ${FEE_TIERS.map((x) => x.pct).join(", ")}`);
  return t.pct * 100;
}

/** Total fee a trader pays per trade, in %. */
export function tradeFeePct(tierPct: number): number {
  return BASE_FEE_PCT + tierPct;
}

/** Share of each trade that goes to the account owner, in %. */
export function ownerSharePct(tierPct: number): number {
  return Math.round((OWNER_BASE_PCT + tierPct) * 100) / 100;
}

/** Share of each trade that goes to Pons, in %. */
export const PROTOCOL_PCT = Math.round(BASE_FEE_PCT * PROTOCOL_SHARE_OF_BASE * 100) / 100;

export const BPS = 10_000n;

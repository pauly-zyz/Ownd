import { encodeAbiParameters, keccak256, parseAbi, zeroAddress, type Address, type Hex, type PublicClient } from "viem";
import { MONTRA_POOL_FEE, MONTRA_TICK_SPACING, POOLS_SLOT } from "./constants";

export interface PoolKey {
  currency0: Address;
  currency1: Address;
  fee: number;
  tickSpacing: number;
  hooks: Address;
}

/** Montra pools pair native HYPE (address(0), always currency0) with the token. */
export function montraPoolKey(token: Address, hook: Address): PoolKey {
  return { currency0: zeroAddress, currency1: token, fee: MONTRA_POOL_FEE, tickSpacing: MONTRA_TICK_SPACING, hooks: hook };
}

export function poolIdOf(key: PoolKey): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }],
      [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks],
    ),
  );
}

export interface Slot0 {
  sqrtPriceX96: bigint;
  tick: number;
  initialized: boolean;
}

export function decodeSlot0(word: Hex): Slot0 {
  const v = BigInt(word);
  const sqrtPriceX96 = v & ((1n << 160n) - 1n);
  let tick = Number((v >> 160n) & 0xffffffn);
  if (tick >= 0x800000) tick -= 0x1000000;
  return { sqrtPriceX96, tick, initialized: sqrtPriceX96 !== 0n };
}

const extsloadAbi = parseAbi(["function extsload(bytes32 slot) view returns (bytes32)"]);

export async function readSlot0(client: Pick<PublicClient, "readContract">, poolManager: Address, poolId: Hex): Promise<Slot0> {
  const slot = keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "uint256" }], [poolId, POOLS_SLOT]));
  const word = await client.readContract({ address: poolManager, abi: extsloadAbi, functionName: "extsload", args: [slot] });
  return decodeSlot0(word);
}

/**
 * Price of 1 token in HYPE. With currency0 = HYPE and currency1 = token (both 18 decimals),
 * sqrtPriceX96^2 / 2^192 = token per HYPE, so HYPE per token is the inverse.
 */
export function hypePerToken(sqrtPriceX96: bigint): number {
  if (sqrtPriceX96 === 0n) return 0;
  const s = Number(sqrtPriceX96) / 2 ** 96;
  const tokenPerHype = s * s;
  return tokenPerHype === 0 ? 0 : 1 / tokenPerHype;
}

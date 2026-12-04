import { encodeAbiParameters, encodeFunctionData, keccak256, parseAbi, zeroAddress, type Address, type Hex } from "viem";
import { BPS, POOL_FEE, TICK_SPACING } from "./constants";

// ---------------------------------------------------------------- pool key ----
export interface PoolKey {
  currency0: Address;
  currency1: Address;
  fee: number;
  tickSpacing: number;
  hooks: Address;
}

/** Graduated ETH-paired launches: native ETH (address 0) is always currency0. */
export function ponsPoolKey(token: Address, hook: Address, fee = POOL_FEE, tickSpacing = TICK_SPACING): PoolKey {
  return { currency0: zeroAddress, currency1: token, fee, tickSpacing, hooks: hook };
}

export function poolIdOf(key: PoolKey): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }],
      [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks],
    ),
  );
}

/** ETH per token from a v4 sqrtPriceX96 where currency0 = ETH, currency1 = token (both 18 dp). */
export function ethPerTokenFromSqrt(sqrtPriceX96: bigint): number {
  if (sqrtPriceX96 === 0n) return 0;
  const s = Number(sqrtPriceX96) / 2 ** 96;
  const tokenPerEth = s * s;
  return tokenPerEth === 0 ? 0 : 1 / tokenPerEth;
}

// ------------------------------------------------------------ bonding curve ----
export interface CurveState {
  quoteReserve: bigint;
  tokenReserve: bigint;
  sellable: bigint;
  feeBps: bigint;
  creatorTaxBps: bigint;
  /** Snipe tax for the buy's recipient (0 after the first 3 seconds). */
  snipeBps?: bigint;
}

export function curveSpotPrice(s: Pick<CurveState, "quoteReserve" | "tokenReserve">): number {
  return s.tokenReserve === 0n ? 0 : Number(s.quoteReserve) / Number(s.tokenReserve);
}

const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;
const amountOut = (inAmt: bigint, rIn: bigint, rOut: bigint) => (inAmt * rOut) / (rIn + inAmt);
const amountIn = (outAmt: bigint, rIn: bigint, rOut: bigint) => (outAmt * rIn) / (rOut - outAmt) + 1n;

/** Exact port of the curve's buy maths (docs.ponsfamily.com/developers/trading#quoting). */
export function quoteCurveBuy(s: CurveState, quoteIn: bigint): { tokensOut: bigint; spent: bigint; refund: bigint } {
  let snipe = s.snipeBps ?? 0n;
  const maxSnipe = BPS - s.feeBps - s.creatorTaxBps - 100n;
  if (snipe > maxSnipe) snipe = maxSnipe;
  let spent = quoteIn;
  const fees = (spent * s.feeBps) / BPS + (spent * s.creatorTaxBps) / BPS + (spent * snipe) / BPS;
  let tokensOut = amountOut(spent - fees, s.quoteReserve, s.tokenReserve);
  if (tokensOut > s.sellable) {
    tokensOut = s.sellable;
    const net = amountIn(s.sellable, s.quoteReserve, s.tokenReserve);
    const grossed = ceilDiv(net * BPS, BPS - s.feeBps - s.creatorTaxBps - snipe);
    spent = grossed < quoteIn ? grossed : quoteIn;
  }
  return { tokensOut, spent, refund: quoteIn - spent };
}

/** Exact port of the curve's sell maths: priced first, fees come off the output. */
export function quoteCurveSell(s: CurveState, tokensIn: bigint): bigint {
  const gross = amountOut(tokensIn, s.tokenReserve, s.quoteReserve);
  return gross - (gross * s.feeBps) / BPS - (gross * s.creatorTaxBps) / BPS;
}

/** Slippage helper: expected * (1 - bps/10000). */
export function applySlippage(expected: bigint, slippageBps: number): bigint {
  return (expected * BigInt(10_000 - slippageBps)) / 10_000n;
}

// ------------------------------------------------------ Uniswap v4 (graduated) ----
/**
 * Swaps through the canonical UniversalRouter (V4_SWAP = 0x10) with actions
 * SWAP_EXACT_IN_SINGLE (0x06), SETTLE_ALL (0x0c), TAKE_ALL (0x0f).
 */
const V4_SWAP = "0x10";
const ACTIONS = "0x060c0f";

const poolKeyComponents = [
  { name: "currency0", type: "address" },
  { name: "currency1", type: "address" },
  { name: "fee", type: "uint24" },
  { name: "tickSpacing", type: "int24" },
  { name: "hooks", type: "address" },
] as const;

const exactInSingleAbi = [
  {
    type: "tuple",
    components: [
      { name: "poolKey", type: "tuple", components: poolKeyComponents },
      { name: "zeroForOne", type: "bool" },
      { name: "amountIn", type: "uint128" },
      { name: "amountOutMinimum", type: "uint128" },
      { name: "hookData", type: "bytes" },
    ],
  },
] as const;

export const universalRouterAbi = parseAbi(["function execute(bytes commands, bytes[] inputs, uint256 deadline) payable"]);
export const permit2Abi = parseAbi([
  "function approve(address token, address spender, uint160 amount, uint48 expiration)",
  "function allowance(address user, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
]);

export interface SwapTx {
  to: Address;
  data: Hex;
  value: bigint;
}

export function buildV4Swap(opts: { router: Address; key: PoolKey; side: "buy" | "sell"; amountIn: bigint; minAmountOut: bigint; deadline: bigint }): SwapTx {
  if (opts.amountIn <= 0n) throw new Error("amountIn must be > 0");
  const zeroForOne = opts.side === "buy"; // currency0 = ETH
  const inCur = zeroForOne ? opts.key.currency0 : opts.key.currency1;
  const outCur = zeroForOne ? opts.key.currency1 : opts.key.currency0;
  const swap = encodeAbiParameters(exactInSingleAbi, [{ poolKey: opts.key, zeroForOne, amountIn: opts.amountIn, amountOutMinimum: opts.minAmountOut, hookData: "0x" }]);
  const settle = encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [inCur, opts.amountIn]);
  const take = encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [outCur, opts.minAmountOut]);
  const input = encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [ACTIONS, [swap, settle, take]]);
  return {
    to: opts.router,
    data: encodeFunctionData({ abi: universalRouterAbi, functionName: "execute", args: [V4_SWAP, [input], opts.deadline] }),
    value: zeroForOne ? opts.amountIn : 0n,
  };
}

/** The v4 Quoter includes the Pons hook's fee cut (spot maths from slot0 does not). */
export const quoterAbi = [
  {
    type: "function",
    name: "quoteExactInputSingle",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "params",
        type: "tuple",
        components: [
          { name: "poolKey", type: "tuple", components: poolKeyComponents },
          { name: "zeroForOne", type: "bool" },
          { name: "exactAmount", type: "uint128" },
          { name: "hookData", type: "bytes" },
        ],
      },
    ],
    outputs: [
      { name: "amountOut", type: "uint256" },
      { name: "gasEstimate", type: "uint256" },
    ],
  },
] as const;

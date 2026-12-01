import { encodeAbiParameters, encodeFunctionData, parseAbi, type Address, type Hex } from "viem";
import type { PoolKey } from "./pool";

/**
 * Uniswap v4 swaps through the canonical UniversalRouter (V4_SWAP = 0x10) with actions
 * SWAP_EXACT_IN_SINGLE (0x06), SETTLE_ALL (0x0c), TAKE_ALL (0x0f).
 * Buy and sell were both executed successfully on the mainnet fork against Montra's hook.
 */
const V4_SWAP = "0x10";
const ACTIONS = "0x060c0f";

const exactInSingleAbi = [
  {
    type: "tuple",
    components: [
      {
        name: "poolKey",
        type: "tuple",
        components: [
          { name: "currency0", type: "address" },
          { name: "currency1", type: "address" },
          { name: "fee", type: "uint24" },
          { name: "tickSpacing", type: "int24" },
          { name: "hooks", type: "address" },
        ],
      },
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
export const erc20Abi = parseAbi([
  "function approve(address spender, uint256 amount) returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function name() view returns (string)",
  "function symbol() view returns (string)",
]);

export interface SwapTx {
  to: Address;
  data: Hex;
  value: bigint;
}

export function buildSwap(opts: {
  router: Address;
  key: PoolKey;
  side: "buy" | "sell";
  amountIn: bigint;
  minAmountOut: bigint;
  deadline: bigint;
}): SwapTx {
  if (opts.amountIn <= 0n) throw new Error("amountIn must be > 0");
  const zeroForOne = opts.side === "buy"; // currency0 = HYPE
  const inCur = zeroForOne ? opts.key.currency0 : opts.key.currency1;
  const outCur = zeroForOne ? opts.key.currency1 : opts.key.currency0;
  const swap = encodeAbiParameters(exactInSingleAbi, [
    { poolKey: opts.key, zeroForOne, amountIn: opts.amountIn, amountOutMinimum: opts.minAmountOut, hookData: "0x" },
  ]);
  const settle = encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [inCur, opts.amountIn]);
  const take = encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [outCur, opts.minAmountOut]);
  const input = encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [ACTIONS, [swap, settle, take]]);
  return {
    to: opts.router,
    data: encodeFunctionData({ abi: universalRouterAbi, functionName: "execute", args: [V4_SWAP, [input], opts.deadline] }),
    value: zeroForOne ? opts.amountIn : 0n,
  };
}

/** Slippage helper: expected * (1 - bps/10000). */
export function applySlippage(expected: bigint, slippageBps: number): bigint {
  return (expected * BigInt(10_000 - slippageBps)) / 10_000n;
}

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
          {
            name: "poolKey",
            type: "tuple",
            components: [
              { name: "currency0", type: "address" },
              { name: "currency1", type: "address" },
              { name: "fee", type: "uint24" },
              { name: "tickSpacing", type: "int24" },
              { name: "hooks", type: "address" },
            ],
          },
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

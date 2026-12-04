import { getAddress, type Address, type Hex, type Log } from "viem";
import { CREATOR_FEE_RECIPIENT_UPDATED_TOPIC, CURVE_BUY_TOPIC, CURVE_SELL_TOPIC, FEES_SWEPT_TOPIC, POOL_FEES_SWEPT_TOPIC, TOKEN_LAUNCHED_TOPIC, V4_SWAP_TOPIC } from "./constants";

type L = Pick<Log, "address" | "topics" | "data" | "transactionHash" | "blockNumber" | "logIndex">;

const word = (data: Hex, i: number) => BigInt(`0x${data.slice(2 + 64 * i, 2 + 64 * (i + 1)) || "0"}`);
const wordAddr = (data: Hex, i: number) => getAddress(`0x${data.slice(2 + 64 * i + 24, 2 + 64 * (i + 1))}`);
const topicAddr = (t: Hex) => getAddress(`0x${t.slice(26)}`);
const int128 = (v: bigint) => (v >= 1n << 127n ? v - (1n << 128n) : v);
const isTopic = (l: L, t: Hex) => l.topics[0]?.toLowerCase() === t;

export interface LaunchEvent {
  token: Address;
  curve: Address;
  deployer: Address;
  pairToken: Address;
  launchConfigId: bigint;
  graduationThreshold: bigint;
  factory: Address;
  txHash: Hex;
  blockNumber: bigint;
  logIndex: number;
}

/** TokenLaunched(address indexed token, address indexed curve, address indexed deployer, address pairToken, uint256 launchConfigId, uint256 graduationThreshold) */
export function decodeTokenLaunched(log: L): LaunchEvent | null {
  const t = log.topics;
  if (!isTopic(log, TOKEN_LAUNCHED_TOPIC) || t.length < 4 || log.data.length < 2 + 64 * 3) return null;
  return {
    token: topicAddr(t[1]!),
    curve: topicAddr(t[2]!),
    deployer: topicAddr(t[3]!),
    pairToken: wordAddr(log.data, 0),
    launchConfigId: word(log.data, 1),
    graduationThreshold: word(log.data, 2),
    factory: getAddress(log.address),
    txHash: log.transactionHash!,
    blockNumber: log.blockNumber!,
    logIndex: log.logIndex!,
  };
}

/** CreatorFeeRecipientUpdated(address indexed token, address indexed previousRecipient, address indexed newRecipient) */
export function decodeRecipientUpdated(log: L): { token: Address; previous: Address; next: Address; blockNumber: bigint; logIndex: number } | null {
  const t = log.topics;
  if (!isTopic(log, CREATOR_FEE_RECIPIENT_UPDATED_TOPIC) || t.length < 4) return null;
  return { token: topicAddr(t[1]!), previous: topicAddr(t[2]!), next: topicAddr(t[3]!), blockNumber: log.blockNumber!, logIndex: log.logIndex! };
}

export interface TradeEvent {
  side: "buy" | "sell";
  trader: Address;
  /** ETH amount of the trade (gross quoteIn for buys, net quoteOut for sells). */
  quote: bigint;
  tokens: bigint;
  fee: bigint;
  tax: bigint;
  /** Execution price in ETH per token (fees excluded). */
  price: number;
  txHash: Hex;
  logIndex: number;
  blockNumber: bigint;
}

/** CurveBuy / CurveSell on a launch's bonding curve. */
export function decodeCurveTrade(log: L): TradeEvent | null {
  const buy = isTopic(log, CURVE_BUY_TOPIC);
  if (!buy && !isTopic(log, CURVE_SELL_TOPIC)) return null;
  if (log.topics.length < 3 || log.data.length < 2 + 64 * 4) return null;
  const a = word(log.data, 0);
  const b = word(log.data, 1);
  const fee = word(log.data, 2);
  const tax = word(log.data, 3);
  // buy: (quoteIn, tokensOut, fee, tax); sell: (tokensIn, quoteOut, fee, tax)
  const quote = buy ? a : b;
  const tokens = buy ? b : a;
  const netQuote = buy ? a - fee - tax : b + fee + tax;
  const price = tokens === 0n ? 0 : Number(netQuote) / Number(tokens);
  return { side: buy ? "buy" : "sell", trader: topicAddr(log.topics[2]!), quote, tokens, fee, tax, price, txHash: log.transactionHash!, logIndex: log.logIndex!, blockNumber: log.blockNumber! };
}

/** FeesSwept(protocol, buyback, creator) on a curve, or PoolFeesSwept(poolId, protocol, buyback, creator, locked) on the hook. */
export function decodeFeesSwept(log: L): { creatorAmount: bigint; poolId: Hex | null; txHash: Hex; logIndex: number; blockNumber: bigint } | null {
  if (isTopic(log, FEES_SWEPT_TOPIC) && log.data.length >= 2 + 64 * 3) {
    return { creatorAmount: word(log.data, 2), poolId: null, txHash: log.transactionHash!, logIndex: log.logIndex!, blockNumber: log.blockNumber! };
  }
  if (isTopic(log, POOL_FEES_SWEPT_TOPIC) && log.topics[1] && log.data.length >= 2 + 64 * 4) {
    return { creatorAmount: word(log.data, 2), poolId: log.topics[1].toLowerCase() as Hex, txHash: log.transactionHash!, logIndex: log.logIndex!, blockNumber: log.blockNumber! };
  }
  return null;
}

/** Uniswap v4 Swap on the PoolManager (pool = ETH/token, ETH is currency0). */
export function decodeV4Swap(log: L): { poolId: Hex; amount0: bigint; amount1: bigint; sqrtPriceX96: bigint; txHash: Hex; logIndex: number; blockNumber: bigint } | null {
  if (!isTopic(log, V4_SWAP_TOPIC) || !log.topics[1] || log.data.length < 2 + 64 * 3) return null;
  return {
    poolId: log.topics[1].toLowerCase() as Hex,
    amount0: int128(word(log.data, 0)),
    amount1: int128(word(log.data, 1)),
    sqrtPriceX96: word(log.data, 2),
    txHash: log.transactionHash!,
    logIndex: log.logIndex!,
    blockNumber: log.blockNumber!,
  };
}

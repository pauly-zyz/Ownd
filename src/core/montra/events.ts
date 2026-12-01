import { getAddress, type Address, type Hex, type Log } from "viem";
import { LAUNCH_EVENT_TOPIC } from "./constants";

export interface LaunchEvent {
  token: Address;
  creator: Address;
  poolId: Hex;
  configId: bigint;
  quoteToken: Address;
  totalSupply: bigint;
  feeRecipient: Address;
  initialBuyHype: bigint;
  tokensOut: bigint;
  txHash: Hex;
  blockNumber: bigint;
  logIndex: number;
}

const word = (data: Hex, i: number) => `0x${data.slice(2 + 64 * i, 2 + 64 * (i + 1))}` as Hex;
const wordAddr = (data: Hex, i: number) => getAddress(`0x${data.slice(2 + 64 * i + 24, 2 + 64 * (i + 1))}`);
const topicAddr = (t: Hex) => getAddress(`0x${t.slice(26)}`);

/**
 * Decode the factory launch event. Layout (inferred, verified on fork):
 * topics: [sig, token, creator, poolId]
 * data:   [configId, quoteToken, ?, totalSupply, initialTick, feeRecipient, ?, initialBuyHype, tokensOut]
 */
export function decodeLaunchEvent(log: Pick<Log, "topics" | "data" | "transactionHash" | "blockNumber" | "logIndex">): LaunchEvent | null {
  const t = log.topics;
  if (t[0]?.toLowerCase() !== LAUNCH_EVENT_TOPIC || t.length < 4 || !t[1] || !t[2] || !t[3]) return null;
  const data = log.data;
  if (data.length < 2 + 64 * 9) return null;
  return {
    token: topicAddr(t[1]),
    creator: topicAddr(t[2]),
    poolId: t[3],
    configId: BigInt(word(data, 0)),
    quoteToken: wordAddr(data, 1),
    totalSupply: BigInt(word(data, 3)),
    feeRecipient: wordAddr(data, 5),
    initialBuyHype: BigInt(word(data, 7)),
    tokensOut: BigInt(word(data, 8)),
    txHash: log.transactionHash!,
    blockNumber: log.blockNumber!,
    logIndex: log.logIndex!,
  };
}

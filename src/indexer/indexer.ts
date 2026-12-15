import { getAddress, numberToHex, type Address, type Hex, type Log, type PublicClient } from "viem";
import { factoryAbi, tokenAbi } from "../core/pons/abis";
import { CREATOR_FEE_RECIPIENT_UPDATED_TOPIC, CURVE_BUY_TOPIC, CURVE_SELL_TOPIC, FEES_SWEPT_TOPIC, POOL_FEES_SWEPT_TOPIC, TOKEN_LAUNCHED_TOPIC, V4_SWAP_TOPIC, type PonsAddresses } from "../core/pons/constants";
import { decodeCurveTrade, decodeFeesSwept, decodeRecipientUpdated, decodeTokenLaunched, decodeV4Swap, type LaunchEvent } from "../core/pons/events";
import { ethPerTokenFromSqrt, poolIdOf, ponsPoolKey } from "../core/pons/market";
import * as repo from "../db/repo";

export interface IndexerOptions {
  client: PublicClient;
  addresses: PonsAddresses;
  /** Factories whose TokenLaunched events count for rule 2. */
  factories: Address[];
  network: string;
  startBlock: bigint;
  chunk: bigint;
  /** Read name/symbol/logo for each launch (imitation warning). Recipients are always read. */
  decodeMetadata: boolean;
  /** Max chunks per scan per tick (serverless time budget). Unlimited when omitted. */
  maxChunks?: number;
  /** Epoch ms after which no new chunk is started (serverless time budget). */
  deadline?: number;
  log?: (msg: string) => void;
}

/** The public RPC refuses a getLogs result over 10,000 logs; stay well below. */
const MAX_LOGS = 9_000;
const MULTICALL_TOKENS = 150;

type RawLog = Log & { address: Address };

export class Indexer {
  constructor(private o: IndexerOptions) {}
  private log(m: string) {
    (this.o.log ?? console.log)(`[indexer:${this.o.network}] ${m}`);
  }
  key(k: string) {
    return `pons:${this.o.network}:${k}`;
  }
  private timeUp(): boolean {
    return this.o.deadline !== undefined && Date.now() > this.o.deadline;
  }

  /** eth_getLogs over [from,to], halving the range when the RPC rejects it or the result is too large. */
  async getLogs(filter: { address: Address | Address[]; topics?: (Hex | Hex[] | null)[] }, from: bigint, to: bigint, attempt = 0): Promise<RawLog[]> {
    let logs: RawLog[] | null = null;
    try {
      const raw = (await this.o.client.request({
        method: "eth_getLogs",
        params: [{ address: filter.address, topics: filter.topics as never, fromBlock: numberToHex(from), toBlock: numberToHex(to) }],
      } as never)) as Array<Record<string, unknown>>;
      logs = raw.map((l) => ({
        ...l,
        address: l.address as Address,
        blockNumber: BigInt(l.blockNumber as string),
        logIndex: Number(BigInt(l.logIndex as string)),
        transactionIndex: Number(BigInt((l.transactionIndex as string) ?? "0x0")),
      })) as unknown as RawLog[];
    } catch (e) {
      // Rate limit: wait and retry the same range (halving would only send more requests).
      if (isRateLimited(e) && attempt < 8) {
        await new Promise((r) => setTimeout(r, Math.min(1000 * 2 ** attempt, 15000)));
        return this.getLogs(filter, from, to, attempt + 1);
      }
      if (to - from < 2n) throw e;
    }
    if (logs && logs.length < MAX_LOGS) return logs;
    if (to - from < 2n) return logs ?? [];
    const mid = from + (to - from) / 2n;
    return [...(await this.getLogs(filter, from, mid)), ...(await this.getLogs(filter, mid + 1n, to))];
  }

  // ------------------------------------------------------------- launches ----
  private async processLaunchLogs(logs: RawLog[]): Promise<number> {
    const factories = new Set(this.o.factories.map((f) => f.toLowerCase()));
    const own = logs.filter((l) => factories.has(l.address.toLowerCase()));
    const launches = own.map((l) => (l.topics[0]?.toLowerCase() === TOKEN_LAUNCHED_TOPIC ? decodeTokenLaunched(l) : null)).filter((e): e is LaunchEvent => !!e);
    await repo.upsertChainLaunches(launches.map((e) => ({ e })));
    // Read each new launch's fee recipient straight away (in memory), so a backfill never has to
    // query the table back. Anything unreadable stays NULL and fillRecipients() retries it.
    for (let i = 0; i < launches.length; i += MULTICALL_TOKENS * 4) {
      const slice = launches.slice(i, i + MULTICALL_TOKENS * 4).map((e) => ({ token: e.token, factory: e.factory }));
      await repo.setLaunchDetails(await this.readDetails(slice).catch(() => []));
    }
    // Recipient changes after launch (creator hand-off or Pons' timelocked override).
    const updates = own
      .map((l) => (l.topics[0]?.toLowerCase() === CREATOR_FEE_RECIPIENT_UPDATED_TOPIC ? decodeRecipientUpdated(l) : null))
      .filter((u): u is NonNullable<typeof u> => !!u)
      .sort((a, b) => (a.blockNumber === b.blockNumber ? a.logIndex - b.logIndex : Number(a.blockNumber - b.blockNumber)));
    await repo.setLaunchDetails(updates.map((u) => ({ token: u.token, feeRecipient: u.next })));
    return launches.length;
  }

  /** Sequential scan of the factories from the stored cursor up to head. */
  async scanLaunches(head: bigint): Promise<number> {
    const k = this.key("launches:last");
    let from = BigInt((await repo.getState(k)) ?? (this.o.startBlock - 1n).toString()) + 1n;
    let n = 0;
    let chunks = 0;
    while (from <= head && (this.o.maxChunks === undefined || chunks++ < this.o.maxChunks) && !this.timeUp()) {
      const to = from + this.o.chunk - 1n > head ? head : from + this.o.chunk - 1n;
      const logs = await this.getLogs({ address: this.o.factories }, from, to);
      const added = await this.processLaunchLogs(logs);
      n += added;
      await repo.setState(k, to.toString());
      if (added) this.log(`launches ${from}-${to}: +${added}`);
      from = to + 1n;
      await this.fillRecipients(); // keep rule-2 data complete as we go
    }
    return n;
  }

  /**
   * Scan an explicit block range without touching the sequential cursor (parallel backfills).
   * Returns the first block NOT yet processed (to + 1 when complete).
   */
  async scanRange(fromBlock: bigint, toBlock: bigint): Promise<{ next: bigint; launches: number }> {
    let from = fromBlock;
    let launches = 0;
    while (from <= toBlock && !this.timeUp()) {
      const to = from + this.o.chunk - 1n > toBlock ? toBlock : from + this.o.chunk - 1n;
      launches += await this.processLaunchLogs(await this.getLogs({ address: this.o.factories }, from, to));
      from = to + 1n;
    }
    return { next: from, launches };
  }

  /** Advance the sequential cursor (only forward). Used after a parallel backfill completes. */
  async advanceCursor(block: bigint): Promise<string> {
    const k = this.key("launches:last");
    const cur = BigInt((await repo.getState(k)) ?? "0");
    if (block > cur) await repo.setState(k, block.toString());
    return (block > cur ? block : cur).toString();
  }

  /**
   * Read creatorFeeRecipient (+ tax, name, symbol, logo) for launches that do not have it yet.
   * The TokenLaunched event does not carry the recipient, so rule 2 depends on this step.
   */
  async fillRecipients(maxTokens = 3000, shard?: { k: number; n: number }): Promise<number> {
    let done = 0;
    while (done < maxTokens && !this.timeUp()) {
      const rows = await repo.launchesMissingRecipient(Math.min(MULTICALL_TOKENS * 4, maxTokens - done), shard);
      if (rows.length === 0) break;
      await repo.setLaunchDetails(await this.readDetails(rows));
      done += rows.length;
    }
    return done;
  }

  /** Read creatorFeeRecipient (+ tax, name, symbol) for these launches via multicall. */
  private async readDetails(rows: Array<{ token: string; factory: string }>): Promise<Parameters<typeof repo.setLaunchDetails>[0]> {
    const updates: Parameters<typeof repo.setLaunchDetails>[0] = [];
    for (let i = 0; i < rows.length; i += MULTICALL_TOKENS) {
      const slice = rows.slice(i, i + MULTICALL_TOKENS);
      const meta = this.o.decodeMetadata;
      const contracts = slice.flatMap((r) => {
        const token = getAddress(r.token);
        const calls: object[] = [{ address: getAddress(r.factory), abi: factoryAbi, functionName: "getLaunchedToken", args: [token] }];
        if (meta) calls.push({ address: token, abi: tokenAbi, functionName: "name" }, { address: token, abi: tokenAbi, functionName: "symbol" });
        return calls;
      });
      const res = await this.o.client.multicall({ contracts: contracts as never, allowFailure: true, batchSize: 0 });
      const per = meta ? 3 : 1;
      slice.forEach((r, j) => {
        const lt = res[j * per] as { status: string; result?: { creatorFeeRecipient: Address; creatorTaxBps: number; exists: boolean } };
        const name = meta ? (res[j * per + 1] as { result?: string }).result : undefined;
        const symbol = meta ? (res[j * per + 2] as { result?: string }).result : undefined;
        if (lt.status === "success" && lt.result?.exists) {
          updates.push({ token: getAddress(r.token), feeRecipient: lt.result.creatorFeeRecipient, creatorTaxBps: Number(lt.result.creatorTaxBps), name: name ?? null, symbol: symbol ?? null });
        } else {
          // Unreadable record: mark with the zero address so it is not retried forever (never matches a profile).
          updates.push({ token: getAddress(r.token), feeRecipient: "0x0000000000000000000000000000000000000000", name: name ?? null, symbol: symbol ?? null });
        }
      });
    }
    return updates;
  }

  // ------------------------------------------------------ Ownd launch status ----
  /** Confirm Ownd's own submitted launches straight from their receipts and re-check the fee route. */
  async confirmPending(): Promise<void> {
    for (const row of await repo.pendingLaunches()) {
      if (!row.tx_hash) continue;
      const r = await confirmFromReceipt(this.o.client, this.o.addresses, row);
      if (r) this.log(`launch #${row.id} ${r}`);
    }
  }

  // ------------------------------------------------- trades & sweeps (Ownd) ----
  async scanTrades(head: bigint): Promise<void> {
    const tracked = await repo.trackedTokens();
    const k = this.key("trades:last");
    const stored = await repo.getState(k);
    if (tracked.length === 0) {
      await repo.setState(k, head.toString());
      return;
    }
    let from = stored ? BigInt(stored) + 1n : head;
    const earliest = tracked.reduce<number | null>((m, t) => (t.confirmed_block != null && (m === null || t.confirmed_block < m) ? t.confirmed_block : m), null);
    if (earliest !== null && BigInt(earliest) < from) from = BigInt(earliest); // a newly tracked token: rescan from its launch (inserts are idempotent)
    const byCurve = new Map(tracked.map((t) => [t.curve.toLowerCase(), getAddress(t.token)]));
    const byPool = new Map(tracked.filter((t) => t.pool_id).map((t) => [t.pool_id!.toLowerCase(), getAddress(t.token)]));
    const poolIds = [...byPool.keys()] as Hex[];
    const tsCache = new Map<bigint, number>();
    const ts = async (b: bigint) => {
      if (!tsCache.has(b)) tsCache.set(b, Number((await this.o.client.getBlock({ blockNumber: b })).timestamp));
      return tsCache.get(b)!;
    };
    let chunks = 0;
    while (from <= head && (this.o.maxChunks === undefined || chunks++ < this.o.maxChunks) && !this.timeUp()) {
      const to = from + this.o.chunk - 1n > head ? head : from + this.o.chunk - 1n;
      const [curveLogs, swapLogs, sweepLogs] = await Promise.all([
        this.getLogs({ address: [...byCurve.keys()] as Address[], topics: [[CURVE_BUY_TOPIC, CURVE_SELL_TOPIC, FEES_SWEPT_TOPIC]] }, from, to),
        poolIds.length ? this.getLogs({ address: this.o.addresses.poolManager, topics: [V4_SWAP_TOPIC, poolIds] }, from, to) : Promise.resolve([]),
        poolIds.length ? this.getLogs({ address: this.o.addresses.hook, topics: [POOL_FEES_SWEPT_TOPIC, poolIds] }, from, to) : Promise.resolve([]),
      ]);
      const trades: Parameters<typeof repo.insertTrades>[0] = [];
      const sweeps: Parameters<typeof repo.insertFeeSweeps>[0] = [];
      const blocks = [...new Set([...curveLogs, ...swapLogs].map((l) => l.blockNumber!))];
      await Promise.all(blocks.map((b) => ts(b).catch(() => 0)));
      for (const l of curveLogs) {
        const token = byCurve.get(l.address.toLowerCase());
        if (!token) continue;
        const t = decodeCurveTrade(l);
        if (t) trades.push({ txHash: t.txHash, logIndex: t.logIndex, token, venue: "curve", side: t.side, eth: t.quote, tokens: t.tokens, price: t.price, blockNumber: t.blockNumber, ts: tsCache.get(t.blockNumber) || null });
        const s = decodeFeesSwept(l);
        if (s) sweeps.push({ txHash: s.txHash, logIndex: s.logIndex, token, creatorAmount: s.creatorAmount, blockNumber: s.blockNumber });
      }
      for (const l of swapLogs) {
        const s = decodeV4Swap(l);
        const token = s && byPool.get(s.poolId);
        if (!s || !token) continue;
        // amount0 = ETH delta from the pool's view: negative = ETH left the pool (a sell).
        const side = s.amount0 > 0n ? "buy" : "sell";
        trades.push({ txHash: s.txHash, logIndex: s.logIndex, token, venue: "pool", side, eth: s.amount0 < 0n ? -s.amount0 : s.amount0, tokens: s.amount1 < 0n ? -s.amount1 : s.amount1, price: ethPerTokenFromSqrt(s.sqrtPriceX96), blockNumber: s.blockNumber, ts: tsCache.get(s.blockNumber) || null });
      }
      for (const l of sweepLogs) {
        const s = decodeFeesSwept(l);
        const token = s?.poolId && byPool.get(s.poolId);
        if (s && token) sweeps.push({ txHash: s.txHash, logIndex: s.logIndex, token, creatorAmount: s.creatorAmount, blockNumber: s.blockNumber });
      }
      await repo.insertTrades(trades);
      await repo.insertFeeSweeps(sweeps);
      await repo.setState(k, to.toString());
      from = to + 1n;
    }
  }

  async tick(): Promise<void> {
    const head = await this.o.client.getBlockNumber();
    await this.confirmPending();
    await this.scanLaunches(head);
    await this.fillRecipients();
    await this.scanTrades(head);
  }
}

/**
 * Confirm one pending Ownd launch from its receipt: find TokenLaunched from the active factory,
 * read the recorded creatorFeeRecipient on chain and compare it with the verified recipient.
 * Returns a short status string, or null when the tx is not mined yet.
 */
export async function confirmFromReceipt(client: PublicClient, addresses: PonsAddresses, row: repo.LaunchRow): Promise<string | null> {
  let receipt;
  try {
    receipt = await client.getTransactionReceipt({ hash: row.tx_hash as Hex });
  } catch {
    return null; // not mined yet
  }
  if (receipt.status !== "success") {
    await repo.failLaunch(row.id, "transaction reverted");
    return "reverted";
  }
  const ev = receipt.logs
    .filter((l) => getAddress(l.address) === getAddress(addresses.factory))
    .map((l) => decodeTokenLaunched(l as never))
    .find(Boolean);
  if (!ev) {
    await repo.failLaunch(row.id, "no TokenLaunched event in receipt");
    return "no launch event";
  }
  const lt = await client.readContract({ address: addresses.factory, abi: factoryAbi, functionName: "getLaunchedToken", args: [ev.token] });
  await repo.upsertChainLaunch(ev, { feeRecipient: lt.creatorFeeRecipient, creatorTaxBps: Number(lt.creatorTaxBps), name: row.name, symbol: row.symbol, image: row.avatar_url });
  const poolId = poolIdOf(ponsPoolKey(ev.token, addresses.hook, Number(lt.poolFee), Number(lt.tickSpacing)));
  if (lt.creatorFeeRecipient.toLowerCase() !== row.recipient.toLowerCase()) {
    // Should be impossible (calldata is checked before signing and after submission) — flag loudly.
    await repo.confirmLaunch(row.id, ev, poolId, "mismatch", `creatorFeeRecipient ${lt.creatorFeeRecipient} != verified ${row.recipient}`);
    return "fee recipient MISMATCH";
  }
  await repo.confirmLaunch(row.id, ev, poolId, "confirmed");
  return `confirmed: token ${ev.token}`;
}

function isRateLimited(e: unknown): boolean {
  const m = String((e as { message?: string })?.message ?? e);
  return /\b429\b|rate.?limit|too many requests/i.test(m);
}

import { getAddress, type Address, type Hex, type Log, type PublicClient } from "viem";
import { LAUNCH_EVENT_TOPIC, LAUNCH_SELECTOR } from "../core/montra/constants";
import { decodeLaunchEvent } from "../core/montra/events";
import { decodeLaunchCalldata } from "../core/montra/launch";
import type { MontraAddresses } from "../core/montra/registry";
import * as repo from "../db/repo";
import { q } from "../db/client";

/** Hook: Claimed(bytes32 indexed poolId, address indexed recipient, uint256 amount). */
export const CLAIMED_TOPIC: Hex = "0x8e516b1bd244658d81db3afcb0a968075b1d535a0e97d62254d5fb333e0e3ec7";
/** Uniswap v4 PoolManager Swap(bytes32 indexed id, address indexed sender, int128, int128, uint160, uint128, int24, uint24). */
export const SWAP_TOPIC: Hex = "0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f";

export interface IndexerOptions {
  client: PublicClient;
  addresses: MontraAddresses;
  network: string;
  startBlock: bigint;
  chunk: bigint;
  decodeMetadata: boolean;
  /** Max chunks per scan per tick (serverless time budget). Unlimited when omitted. */
  maxChunks?: number;
  /** Epoch ms after which no new chunk is started (serverless time budget). */
  deadline?: number;
  log?: (msg: string) => void;
}

const toInt128 = (h: string) => {
  const v = BigInt(`0x${h}`);
  return v >= 1n << 127n ? v - (1n << 128n) : v;
};

export class Indexer {
  constructor(private o: IndexerOptions) {}
  private log(m: string) {
    (this.o.log ?? console.log)(`[indexer:${this.o.network}] ${m}`);
  }
  private key(k: string) {
    return `${this.o.network}:${k}`;
  }

  /** Fetch logs in [from,to], halving the range when the RPC rejects it. */
  private async getLogs(address: Address, topic0: Hex, from: bigint, to: bigint): Promise<Log[]> {
    try {
      const logs = await this.o.client.getLogs({ address, fromBlock: from, toBlock: to } as never);
      // Filter client-side: the Elysium RPC was observed to not always honour topic filters.
      return (logs as Log[]).filter((l) => l.topics[0]?.toLowerCase() === topic0);
    } catch (e) {
      if (to - from < 10n) throw e;
      const mid = from + (to - from) / 2n;
      return [...(await this.getLogs(address, topic0, from, mid)), ...(await this.getLogs(address, topic0, mid + 1n, to))];
    }
  }

  private timeUp(): boolean {
    return this.o.deadline !== undefined && Date.now() > this.o.deadline;
  }

  async scanLaunches(head: bigint): Promise<number> {
    const k = this.key("launches:last");
    let from = BigInt((await repo.getState(k)) ?? (this.o.startBlock - 1n).toString()) + 1n;
    let n = 0;
    let chunks = 0;
    while (from <= head && (this.o.maxChunks === undefined || chunks++ < this.o.maxChunks) && !this.timeUp()) {
      const to = from + this.o.chunk - 1n > head ? head : from + this.o.chunk - 1n;
      const logs = await this.getLogs(this.o.addresses.factory, LAUNCH_EVENT_TOPIC, from, to);
      const events = logs.map((l) => decodeLaunchEvent(l)).filter((e): e is NonNullable<typeof e> => !!e);
      const items: Array<{ e: (typeof events)[number]; meta?: { name?: string; symbol?: string; image?: string; description?: string } }> = [];
      // Fetch calldata metadata concurrently (the HTTP transport batches JSON-RPC calls).
      const CONC = 40;
      for (let i = 0; i < events.length; i += CONC) {
        const slice = events.slice(i, i + CONC);
        const metas = this.o.decodeMetadata ? await Promise.all(slice.map((e) => this.metadataFor(e.txHash))) : slice.map(() => undefined);
        slice.forEach((e, j) => items.push({ e, meta: metas[j] }));
      }
      await repo.upsertOnchainLaunches(items);
      n += items.length;
      await repo.setState(k, to.toString());
      if (logs.length) this.log(`launches ${from}-${to}: +${logs.length}`);
      from = to + 1n;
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
      const logs = await this.getLogs(this.o.addresses.factory, LAUNCH_EVENT_TOPIC, from, to);
      const events = logs.map((l) => decodeLaunchEvent(l)).filter((e): e is NonNullable<typeof e> => !!e);
      const items: Array<{ e: (typeof events)[number]; meta?: { name?: string; symbol?: string; image?: string; description?: string } }> = [];
      for (let i = 0; i < events.length; i += 40) {
        const slice = events.slice(i, i + 40);
        const metas = this.o.decodeMetadata ? await Promise.all(slice.map((e) => this.metadataFor(e.txHash))) : slice.map(() => undefined);
        slice.forEach((e, j) => items.push({ e, meta: metas[j] }));
      }
      await repo.upsertOnchainLaunches(items);
      launches += items.length;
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

  private async metadataFor(txHash: Hex) {
    let tx;
    for (let attempt = 0; attempt < 4 && !tx; attempt++) {
      try {
        tx = await this.o.client.getTransaction({ hash: txHash });
      } catch {
        await new Promise((r) => setTimeout(r, 300 * 2 ** attempt)); // RPC hiccup / rate limit: back off and retry
      }
    }
    if (!tx || !tx.to || getAddress(tx.to) !== getAddress(this.o.addresses.factory) || tx.input.slice(0, 10) !== LAUNCH_SELECTOR) return undefined;
    try {
      const p = decodeLaunchCalldata(tx.input);
      return { name: p.name.slice(0, 200), symbol: p.symbol.slice(0, 50), image: p.meta.image.slice(0, 500), description: p.meta.description.slice(0, 1000) };
    } catch {
      return undefined; // non-standard input
    }
  }

  /** Confirm Ownd's own submitted launches straight from their receipts and re-check the fee route. */
  async confirmPending(): Promise<void> {
    for (const row of await repo.pendingLaunches()) {
      if (!row.tx_hash) continue;
      let receipt;
      try {
        receipt = await this.o.client.getTransactionReceipt({ hash: row.tx_hash as Hex });
      } catch {
        continue; // not mined yet
      }
      if (receipt.status !== "success") {
        await repo.failLaunch(row.id, "transaction reverted");
        this.log(`launch #${row.id} reverted`);
        continue;
      }
      const ev = receipt.logs
        .filter((l) => getAddress(l.address) === getAddress(this.o.addresses.factory))
        .map((l) => decodeLaunchEvent(l))
        .find(Boolean);
      if (!ev) {
        await repo.failLaunch(row.id, "no launch event in receipt");
        continue;
      }
      await repo.upsertOnchainLaunch(ev, { name: row.name, symbol: row.symbol });
      if (ev.feeRecipient.toLowerCase() !== row.recipient.toLowerCase()) {
        // Should be impossible (calldata is checked before signing) — flag loudly.
        await repo.confirmLaunch(row.id, ev, "mismatch", `feeRecipient ${ev.feeRecipient} != verified ${row.recipient}`);
        this.log(`!!! launch #${row.id} fee recipient MISMATCH`);
      } else {
        await repo.confirmLaunch(row.id, ev, "confirmed");
        this.log(`launch #${row.id} confirmed: token ${ev.token}`);
      }
    }
  }

  async scanPools(head: bigint): Promise<void> {
    const pools = new Set((await repo.owndPoolIds()).map((p) => p.toLowerCase()));
    const k = this.key("pools:last");
    const stored = await repo.getState(k);
    // First run: start near the earliest Ownd launch, otherwise at head.
    let from = stored ? BigInt(stored) + 1n : head;
    if (!stored) {
      const first = await q<{ b: number | null }>(
        `SELECT MIN(o.block_number) AS b FROM onchain_launches o JOIN ownd_launches l ON l.token = o.token`,
      );
      if (first[0]?.b) from = BigInt(first[0].b);
    }
    if (pools.size === 0) {
      await repo.setState(k, head.toString());
      return;
    }
    const tsCache = new Map<bigint, number>();
    let chunks = 0;
    while (from <= head && (this.o.maxChunks === undefined || chunks++ < this.o.maxChunks) && !this.timeUp()) {
      const to = from + this.o.chunk - 1n > head ? head : from + this.o.chunk - 1n;
      for (const l of await this.getLogs(this.o.addresses.hook, CLAIMED_TOPIC, from, to)) {
        const pool = l.topics[1]?.toLowerCase();
        if (!pool || !pools.has(pool) || !l.topics[2]) continue;
        await repo.insertClaim({ txHash: l.transactionHash!, logIndex: l.logIndex!, poolId: pool as Hex, recipient: getAddress(`0x${l.topics[2].slice(26)}`), amount: BigInt(l.data.slice(0, 66)), blockNumber: l.blockNumber! });
      }
      for (const l of await this.getLogs(this.o.addresses.poolManager, SWAP_TOPIC, from, to)) {
        const pool = l.topics[1]?.toLowerCase();
        if (!pool || !pools.has(pool)) continue;
        const d = l.data.slice(2);
        let ts = tsCache.get(l.blockNumber!);
        if (ts === undefined) {
          ts = Number((await this.o.client.getBlock({ blockNumber: l.blockNumber! })).timestamp);
          tsCache.set(l.blockNumber!, ts);
        }
        await repo.insertSwap({ txHash: l.transactionHash!, logIndex: l.logIndex!, poolId: pool as Hex, amount0: toInt128(d.slice(0, 64)), amount1: toInt128(d.slice(64, 128)), sqrtPriceX96: BigInt(`0x${d.slice(128, 192)}`), blockNumber: l.blockNumber!, ts });
      }
      await repo.setState(k, to.toString());
      from = to + 1n;
    }
  }

  async tick(): Promise<void> {
    const head = await this.o.client.getBlockNumber();
    await this.confirmPending();
    await this.scanLaunches(head);
    await this.scanPools(head);
  }
}

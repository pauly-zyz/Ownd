/**
 * Ownd indexer: records every Montra launch (for duplicate detection), confirms Ownd launches,
 * and tracks fee claims + swaps for Ownd pools.
 *   npm run indexer            # loop
 *   npm run indexer -- --once  # single pass
 */
import { network, publicClient, montra } from "../server/config";
import { Indexer } from "./indexer";

async function main() {
  const n = network();
  const addrs = await montra();
  const idx = new Indexer({
    client: publicClient(),
    addresses: addrs,
    network: n.name,
    startBlock: BigInt(process.env.INDEXER_START_BLOCK ?? "588000"),
    chunk: BigInt(process.env.INDEXER_CHUNK ?? "50000"),
    decodeMetadata: process.env.INDEXER_DECODE_METADATA !== "false",
  });
  console.log(`[indexer] network=${n.name} chain=${n.chain.id} factory=${addrs.factory} (${addrs.source})`);
  const once = process.argv.includes("--once");
  const poll = Number(process.env.INDEXER_POLL_MS ?? "4000");
  for (;;) {
    try {
      await idx.tick();
    } catch (e) {
      console.error("[indexer] tick failed:", (e as Error).message);
    }
    if (once) break;
    await new Promise((r) => setTimeout(r, poll));
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

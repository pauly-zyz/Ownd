/**
 * Ownd indexer: records every Pons v2 launch and its creator fee recipient (rule 2), confirms
 * Ownd launches, and tracks trades + fee sweeps for Ownd tokens.
 *   npm run indexer            # loop
 *   npm run indexer -- --once  # single pass
 */
import { makeIndexer, network, pons } from "../server/config";

async function main() {
  const n = network();
  const idx = await makeIndexer({ log: (m) => console.log(m) });
  console.log(`[indexer] network=${n.name} chain=${n.chain.id} factory=${pons().factory}`);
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

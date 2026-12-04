import { NextResponse } from "next/server";
import { makeIndexer, network, ponsAvailability } from "@/server/config";
import { indexerStatus } from "@/server/services";
import * as repo from "@/db/repo";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Time-bounded indexer pass for serverless hosting (Vercel Cron, or repeated calls during a
 * backfill). Requires `Authorization: Bearer $CRON_SECRET` (Vercel Cron sends it automatically).
 *   ?from=&to=   scan a block range without moving the cursor (parallel backfill)
 *   ?advance=N   move the sequential cursor forward to N
 *   ?fill=1      only read missing fee recipients (&shard=k&shards=n to split across parallel calls)
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!ponsAvailability().available) return NextResponse.json({ skipped: "pons unavailable on this network" });
  const n = network();
  const u = new URL(req.url);
  const budget = Math.min(Number(u.searchParams.get("budget") ?? "240"), 280) * 1000;
  const idx = await makeIndexer({ deadline: Date.now() + budget });
  if (u.searchParams.get("advance")) {
    return NextResponse.json({ launchesLast: await idx.advanceCursor(BigInt(u.searchParams.get("advance")!)), status: await indexerStatus() });
  }
  if (u.searchParams.get("from") && u.searchParams.get("to")) {
    try {
      const r = await idx.scanRange(BigInt(u.searchParams.get("from")!), BigInt(u.searchParams.get("to")!));
      return NextResponse.json({ ok: true, next: r.next.toString(), launches: r.launches });
    } catch (e) {
      return NextResponse.json({ ok: false, error: (e as Error).message.slice(0, 200) });
    }
  }
  if (u.searchParams.get("fill")) {
    try {
      const shards = Number(u.searchParams.get("shards") ?? "1");
      const shard = shards > 1 ? { k: Number(u.searchParams.get("shard") ?? "0"), n: shards } : undefined;
      const filled = await idx.fillRecipients(Number(u.searchParams.get("max") ?? "20000"), shard);
      return NextResponse.json({ ok: true, filled, missing: await repo.countLaunchesMissingRecipient(), total: await repo.chainLaunchCount() });
    } catch (e) {
      return NextResponse.json({ ok: false, error: (e as Error).message.slice(0, 200) });
    }
  }
  const t0 = Date.now();
  let error: string | null = null;
  try {
    await idx.tick();
  } catch (e) {
    error = (e as Error).message.slice(0, 200);
  }
  return NextResponse.json({ ok: !error, error, network: n.name, ms: Date.now() - t0, launchesLast: await repo.getState(idx.key("launches:last")), status: await indexerStatus() });
}

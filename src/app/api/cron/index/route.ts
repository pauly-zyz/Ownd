import { NextResponse } from "next/server";
import { Indexer } from "@/indexer/indexer";
import { montra, montraAvailability, network, publicClient } from "@/server/config";
import { indexerStatus } from "@/server/services";
import * as repo from "@/db/repo";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Time-bounded indexer pass for serverless hosting (Vercel Cron, or repeated calls during a
 * backfill). Requires `Authorization: Bearer $CRON_SECRET` (Vercel Cron sends it automatically).
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!montraAvailability().available) return NextResponse.json({ skipped: "montra unavailable on this network" });
  const n = network();
  const budget = Math.min(Number(new URL(req.url).searchParams.get("budget") ?? "240"), 280) * 1000;
  const idx = new Indexer({
    client: publicClient(),
    addresses: await montra(),
    network: n.name,
    startBlock: BigInt(process.env.INDEXER_START_BLOCK ?? "588000"),
    chunk: BigInt(process.env.INDEXER_CHUNK ?? "50000"),
    decodeMetadata: process.env.INDEXER_DECODE_METADATA !== "false",
    deadline: Date.now() + budget,
    log: () => {},
  });
  const u = new URL(req.url);
  // Parallel backfill helpers: ?from=&to= scans a range without moving the cursor; ?advance= moves it forward.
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
  const t0 = Date.now();
  let error: string | null = null;
  try {
    await idx.tick();
  } catch (e) {
    error = (e as Error).message.slice(0, 200);
  }
  return NextResponse.json({ ok: !error, error, network: n.name, ms: Date.now() - t0, launchesLast: await repo.getState(`${n.name}:launches:last`), status: await indexerStatus() });
}

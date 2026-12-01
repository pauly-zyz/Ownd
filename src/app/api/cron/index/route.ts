import { NextResponse } from "next/server";
import { Indexer } from "@/indexer/indexer";
import { montra, montraAvailability, network, publicClient } from "@/server/config";
import * as repo from "@/db/repo";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * One bounded indexer pass for serverless hosting (Vercel Cron or an external pinger).
 * Requires `Authorization: Bearer $CRON_SECRET`. A full history sync should still be done with
 * the long-running `npm run indexer` against the same DATABASE_URL.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!montraAvailability().available) return NextResponse.json({ skipped: "montra unavailable on this network" });
  const n = network();
  const idx = new Indexer({
    client: publicClient(),
    addresses: await montra(),
    network: n.name,
    startBlock: BigInt(process.env.INDEXER_START_BLOCK ?? "588000"),
    chunk: BigInt(process.env.INDEXER_CHUNK ?? "50000"),
    decodeMetadata: process.env.INDEXER_DECODE_METADATA !== "false",
    maxChunks: Number(process.env.INDEXER_MAX_CHUNKS_PER_RUN ?? "5"),
    log: () => {},
  });
  await idx.tick();
  return NextResponse.json({ ok: true, network: n.name, launchesLast: await repo.getState(`${n.name}:launches:last`) });
}

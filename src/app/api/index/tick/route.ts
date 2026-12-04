import { NextResponse } from "next/server";
import { makeIndexer, network, ponsAvailability } from "@/server/config";
import { indexerStatus } from "@/server/services";
import * as repo from "@/db/repo";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MIN_INTERVAL_MS = 55_000;
const BUDGET_MS = 45_000;

/**
 * Public, throttled indexer tick: at most one bounded pass per minute, whoever calls it
 * (site visitors, a scheduled GitHub Action, Vercel Cron). It only reads public chain data.
 */
async function tick() {
  if (!ponsAvailability().available) return NextResponse.json({ skipped: "pons unavailable" });
  const key = `pons:${network().name}:tick:last`;
  const last = Number((await repo.getState(key)) ?? "0");
  if (Date.now() - last < MIN_INTERVAL_MS) return NextResponse.json({ skipped: "throttled", status: await indexerStatus() });
  await repo.setState(key, String(Date.now()));
  const idx = await makeIndexer({ deadline: Date.now() + BUDGET_MS });
  let error: string | null = null;
  try {
    await idx.tick();
  } catch (e) {
    error = (e as Error).message.slice(0, 160);
  }
  return NextResponse.json({ ok: !error, error, status: await indexerStatus() });
}

export const GET = tick;
export const POST = tick;

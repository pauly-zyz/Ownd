import { NextResponse } from "next/server";
import { HttpError } from "./services";
import { LaunchGuardError } from "../core/montra/launch";
import { MainnetNotAllowedError } from "../core/chains";

const json = (data: unknown, status = 200) =>
  new NextResponse(JSON.stringify(data, (_k, v) => (typeof v === "bigint" ? v.toString() : v)), { status, headers: { "content-type": "application/json" } });

export async function handle(fn: () => Promise<unknown>) {
  try {
    return json(await fn());
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message, code: e.code }, e.status);
    if (e instanceof LaunchGuardError) return json({ error: e.message, code: e.code }, 422);
    if (e instanceof MainnetNotAllowedError) return json({ error: e.message, code: "MAINNET_DISABLED" }, 403);
    console.error(e);
    return json({ error: "Terjadi kesalahan internal" }, 500);
  }
}

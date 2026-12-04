import { beforeEach, describe, expect, it } from "vitest";
import { createClient } from "@libsql/client";
import { getAddress, type Hex } from "viem";
import { setDbForTests } from "@/db/client";
import * as repo from "@/db/repo";
import type { LaunchEvent } from "@/core/pons/events";

const ADDR = getAddress("0x8bf55750830c70050c450ea7b840e87fa83f5255");
const ev = (over: Partial<LaunchEvent> = {}): LaunchEvent => ({
  token: getAddress("0xc97b7d346209f6c1b67b7c56048cfab564ab1cee"), curve: getAddress("0x06ead1ae88167e1e0cae72c4122e925c57009549"),
  deployer: getAddress("0x00e476d08c3dff70557e4df9b74e28a0c5580000"), pairToken: "0x0000000000000000000000000000000000000000", launchConfigId: 0n,
  graduationThreshold: 42n * 10n ** 17n, factory: getAddress("0x7eD598BcEf8bd9Edd8C97A195C6d13f40801EC7e"), txHash: ("0x" + "01".repeat(32)) as Hex, blockNumber: 10n, logIndex: 1, ...over,
});
const POOL = ("0x" + "cc".repeat(32)) as Hex;
const profile = { platform: "pumpfun" as const, profileId: "uid-1", evmAddress: ADDR, username: "EastDandyWave", avatarUrl: "https://img/a.webp" };

beforeEach(() => setDbForTests(createClient({ url: ":memory:" })));

describe("duplicate detection (rule 2)", () => {
  it("clean profile has no duplicates", async () => {
    expect(await repo.duplicateCheck(profile)).toEqual({ existing: [], optedOut: false, similar: [] });
  });
  it("detects on-chain tokens already paying fees to the address", async () => {
    await repo.upsertChainLaunch(ev(), { feeRecipient: ADDR });
    const d = await repo.duplicateCheck(profile);
    expect(d.existing).toEqual([{ token: "0xc97b7d346209f6c1b67b7c56048cfab564ab1cee", source: "onchain" }]);
  });
  it("follows fee-recipient changes after launch (CreatorFeeRecipientUpdated)", async () => {
    await repo.upsertChainLaunches([{ e: ev() }]);
    expect(await repo.countLaunchesMissingRecipient()).toBe(1);
    await repo.setLaunchDetails([{ token: ev().token, feeRecipient: getAddress("0x00e476d08c3dff70557e4df9b74e28a0c5580000") }]);
    expect(await repo.countLaunchesMissingRecipient()).toBe(0);
    expect((await repo.duplicateCheck(profile)).existing).toEqual([]);
    await repo.setLaunchDetails([{ token: ev().token, feeRecipient: ADDR }]); // handed to the profile's wallet later
    expect((await repo.duplicateCheck(profile)).existing).toHaveLength(1);
  });
  it("same-name / same-avatar tokens are reported as warnings, not blockers", async () => {
    await repo.upsertChainLaunch(ev(), { name: "eastdandywave", symbol: "EDW" });
    let d = await repo.duplicateCheck(profile);
    expect(d.existing).toEqual([]);
    expect(d.similar?.[0].name).toBe("eastdandywave");
    setDbForTests(createClient({ url: ":memory:" }));
    await repo.upsertChainLaunch(ev(), { name: "Something", symbol: "X", image: "https://img/a.webp" });
    d = await repo.duplicateCheck(profile);
    expect(d.existing).toEqual([]);
    expect(d.similar).toHaveLength(1);
  });
  it("one live Ownd token per profile, enforced by the DB", async () => {
    const mk = () => repo.insertPreparedLaunch({ platform: "pumpfun", profileId: "uid-1", username: "x", avatarUrl: null, recipient: ADDR, sources: [], tierPct: 1, name: "X", symbol: "X", network: "fork" });
    const a = await mk();
    const b = await mk(); // prepared rows are allowed (abandoned previews)
    await repo.markSubmitted(a, ("0x" + "aa".repeat(32)) as Hex, ADDR);
    expect((await repo.duplicateCheck(profile)).existing[0].source).toBe("ownd");
    await expect(repo.markSubmitted(b, ("0x" + "bb".repeat(32)) as Hex, ADDR)).rejects.toThrow(/UNIQUE/);
    // a failed launch frees the profile again
    await repo.failLaunch(a, "reverted");
    await repo.markSubmitted(b, ("0x" + "bb".repeat(32)) as Hex, ADDR);
    expect((await repo.launchById(b))?.status).toBe("pending");
  });
  it("opt-out blocks and hides", async () => {
    await repo.recordOptOut({ platform: "pumpfun", profileId: "uid-1", address: ADDR, message: "m", signature: "0x01" });
    expect((await repo.duplicateCheck(profile)).optedOut).toBe(true);
    const id = await repo.insertPreparedLaunch({ platform: "pumpfun", profileId: "uid-1", username: "x", avatarUrl: null, recipient: ADDR, sources: [], tierPct: 1, name: "X", symbol: "X", network: "fork" });
    await repo.markSubmitted(id, ("0x" + "cc".repeat(32)) as Hex, ADDR);
    await repo.confirmLaunch(id, ev(), POOL, "confirmed");
    expect(await repo.listOwndTokens()).toHaveLength(0);
    expect(await repo.listOwndTokens({ includeHidden: true })).toHaveLength(1);
  });
});

describe("fees & trades", () => {
  it("sums credited creator fees per token, ignoring duplicate logs", async () => {
    const t = ev().token;
    await repo.insertFeeSweeps([{ txHash: ("0x" + "01".repeat(32)) as Hex, logIndex: 0, token: t, creatorAmount: 5n, blockNumber: 1n }]);
    await repo.insertFeeSweeps([{ txHash: ("0x" + "01".repeat(32)) as Hex, logIndex: 0, token: t, creatorAmount: 5n, blockNumber: 1n }]); // dup ignored
    await repo.insertFeeSweeps([{ txHash: ("0x" + "02".repeat(32)) as Hex, logIndex: 3, token: t, creatorAmount: 7n, blockNumber: 2n }]);
    expect(await repo.totalSwept(t)).toBe(12n);
  });
  it("records trades for the chart and volume", async () => {
    const t = ev().token;
    await repo.insertTrades([
      { txHash: ("0x" + "03".repeat(32)) as Hex, logIndex: 0, token: t, venue: "curve", side: "buy", eth: 10n ** 17n, tokens: 10n ** 24n, price: 1e-7, blockNumber: 5n, ts: 100 },
      { txHash: ("0x" + "04".repeat(32)) as Hex, logIndex: 1, token: t, venue: "pool", side: "sell", eth: 5n * 10n ** 16n, tokens: 10n ** 23n, price: 2e-7, blockNumber: 6n, ts: 101 },
    ]);
    expect((await repo.tradesForToken(t)).map((x) => x.venue)).toEqual(["curve", "pool"]);
    expect(await repo.tradeStats(t)).toEqual({ trades: 2, volumeWei: 15n * 10n ** 16n });
  });
});

import { dbConfig } from "@/db/client";
describe("dbConfig", () => {
  it("prefers the Turso integration vars, ignores non-libsql URLs, falls back to /tmp on Vercel", () => {
    expect(dbConfig({ TURSO_DATABASE_URL: "libsql://x.turso.io", TURSO_AUTH_TOKEN: "t" })).toEqual({ url: "libsql://x.turso.io", authToken: "t" });
    expect(dbConfig({ DATABASE_URL: "libsql://y.turso.io", DATABASE_AUTH_TOKEN: "d" })).toEqual({ url: "libsql://y.turso.io", authToken: "d" });
    expect(dbConfig({ DATABASE_URL: "postgres://neon", VERCEL: "1" })).toEqual({ url: "file:/tmp/ownd.db" });
    expect(dbConfig({})).toEqual({ url: "file:./ownd.db" });
  });
});

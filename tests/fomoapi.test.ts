import { describe, expect, it } from "vitest";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { FomoApiClient } from "@/core/resolver/fomoapi";
import { resolveFomo } from "@/core/resolver/fomo";
import type { Fetcher } from "@/core/resolver/types";

const owner = privateKeyToAccount(generatePrivateKey());
const other = privateKeyToAccount(generatePrivateKey());
const trader = (o: Record<string, unknown> = {}) => ({ rank: 1, handle: "Unipcs", userId: "u1", displayName: "Unipcs", pnlUsd: 1047097, followers: 879521,
  wallets: { solana: "2heJ", evm: owner.address.toLowerCase(), verified: true, evidence: { evm: "onchain-holdings" } }, avatar: "https://img/a.jpg", ...o });
const mock = (routes: Record<string, { status: number; body: unknown }>, seen: string[] = []): Fetcher => async (url, init) => {
  seen.push(String((init?.headers as Record<string, string>)?.authorization));
  const u = new URL(url); const r = routes[u.pathname + u.search] ?? { status: 404, body: {} };
  return new Response(JSON.stringify(r.body), { status: r.status });
};

describe("FomoApiClient", () => {
  it("parses the leaderboard, normalises handles/addresses and dedupes", async () => {
    const seen: string[] = [];
    const c = new FomoApiClient({ apiKey: "k", fetcher: mock({ "/v2/leaderboard/7d?limit=50": { status: 200, body: { traders: [trader(), trader(), trader({ handle: "x", wallets: { evm: "garbage" } }), { nope: 1 }] } } }, seen) });
    const list = await c.leaderboard("7d", 50);
    expect(list.map((p) => [p.handle, p.evm])).toEqual([["unipcs", owner.address], ["x", null]]);
    expect(list[0]).toMatchObject({ pnlUsd: 1047097, followers: 879521, avatarUrl: "https://img/a.jpg", walletVerified: true, evidence: "onchain-holdings" });
    expect(seen[0]).toBe("Bearer k");
  });
  it("user(): null for unknown handles, throws on errors", async () => {
    const c = new FomoApiClient({ apiKey: "k", fetcher: mock({ "/v2/users/a": { status: 200, body: trader() }, "/v2/users/gone": { status: 503, body: {} }, "/v2/users/err": { status: 500, body: {} } }) });
    expect((await c.user("a"))?.evm).toBe(owner.address);
    expect(await c.user("gone")).toBeNull();
    await expect(c.user("err")).rejects.toThrow(/500/);
    await expect(new FomoApiClient({ apiKey: "k", fetcher: mock({}) }).leaderboard()).rejects.toThrow(/404/);
  });
});

describe("resolveFomo with the independent index", () => {
  const eoa = { getCode: async () => "0x" };
  const reg = { handle: "unipcs", address: owner.address, signature: "0x01" as const, createdAt: "2026-12-01T00:00:00Z" };
  const idx = (evm: `0x${string}` | null) => ({ handle: "unipcs", userId: null, displayName: null, avatarUrl: "https://img/a.jpg", followers: 5, pnlUsd: 1, rank: 1, evm, solana: null, walletVerified: true, evidence: null });
  it("unregistered + index-verified wallet: tokenizable to the indexed wallet", async () => {
    const p = await resolveFomo("unipcs", null, eoa, idx(owner.address));
    expect(p.level).toBe("verified");
    expect(p.evmAddress).toBe(owner.address);
    expect(p.sources.find((s) => s.kind === "fomoapi_index")?.ok).toBe(true);
    expect(p.avatarUrl).toBe("https://img/a.jpg");
  });
  it("unregistered + provider-claimed wallet: tokenizable, labelled as not matched on-chain", async () => {
    const p = await resolveFomo("unipcs", null, eoa, { ...idx(owner.address), walletVerified: false, evidence: "provider-claimed" });
    expect(p.level).toBe("verified");
    expect(p.sources.find((s) => s.kind === "fomoapi_index")?.label).toMatch(/NOT matched/);
  });
  it("EVM proven by holdings while only the Solana wallet is unconfirmed: tokenizable, labelled matched", async () => {
    const p = await resolveFomo("unipcs", null, eoa, { ...idx(owner.address), walletVerified: false, evidence: "onchain-holdings" });
    expect(p.level).toBe("verified");
    expect(p.sources.find((s) => s.kind === "fomoapi_index")?.label).toMatch(/matched to on-chain holdings/);
  });
  it("unregistered + wallet the index does NOT mark verified: not tokenizable", async () => {
    const p = await resolveFomo("unipcs", null, eoa, { ...idx(owner.address), walletVerified: false });
    expect(p.level).toBe("unverified");
    expect(p.evmAddress).toBeNull();
  });
  it("unregistered + indexed wallet that is a contract: not tokenizable", async () => {
    const p = await resolveFomo("unipcs", null, { getCode: async () => "0x6080604052" }, idx(owner.address));
    expect(p.level).toBe("unverified");
  });
  it("registered + index match: verified, no self-attested caveat", async () => {
    const p = await resolveFomo("unipcs", reg, eoa, idx(owner.address));
    expect(p.level).toBe("verified");
    expect(p.sources.some((s) => s.kind === "fomo_handle_link")).toBe(false);
    expect(p.sources.find((s) => s.kind === "fomoapi_index")?.ok).toBe(true);
  });
  it("registered + index mismatch: unverified", async () => {
    const p = await resolveFomo("unipcs", reg, eoa, idx(other.address));
    expect(p.level).toBe("unverified");
    expect(p.reasons.join(" ")).toMatch(/differs/);
  });
  it("registered + no index record: verified, labelled self-attested", async () => {
    const p = await resolveFomo("unipcs", reg, eoa, null);
    expect(p.level).toBe("verified");
    expect(p.sources.find((s) => s.kind === "fomo_handle_link")?.label).toMatch(/self-attested/);
  });
});

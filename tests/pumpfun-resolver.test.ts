import { describe, expect, it } from "vitest";
import { PumpfunResolver } from "@/core/resolver/pumpfun";
import type { Fetcher } from "@/core/resolver/types";

const SOL = "FsvpK8aXeo3snmrayN3SnyHXbHCAQT2RQcFMpoAn7b7s";
const EVM = "0x8bf55750830c70050c450ea7b840e87fa83f5255";
const user = (over: Record<string, unknown> = {}) => ({
  address: SOL,
  userId: "e5f3fa8a-ff9d-49a5-8719-90c556b508a2",
  is_banned: false,
  username: "EastDandyWave",
  profile_image: "https://example.invalid/a.webp",
  followers: 29,
  x_username: null,
  canonical_svm_wallet: SOL,
  canonical_evm_wallet: EVM,
  ...over,
});

function mockFetch(routes: Record<string, { status: number; body: unknown }>): Fetcher {
  return async (url: string) => {
    const path = new URL(url).pathname + new URL(url).search;
    const r = routes[path] ?? { status: 404, body: { message: "User not found" } };
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { "content-type": "application/json" } });
  };
}
const eoa = { getCode: async () => "0x" };
const contract = { getCode: async () => "0x6080604052" };
const fixedNow = () => new Date("2026-12-01T00:00:00Z");

describe("PumpfunResolver.resolve", () => {
  it("verifies when api + round-trip + EOA all agree", async () => {
    const r = new PumpfunResolver({ fetcher: mockFetch({ [`/users/${SOL}`]: { status: 200, body: user() }, [`/users/0x8bF55750830c70050C450ea7B840e87fa83F5255`]: { status: 200, body: user({ address: EVM }) } }), chain: eoa, now: fixedNow });
    const p = await r.resolve(SOL);
    expect(p?.level).toBe("verified");
    expect(p?.evmAddress).toBe("0x8bF55750830c70050C450ea7B840e87fa83F5255");
    expect(p?.sources.map((s) => [s.kind, s.ok])).toEqual([["pumpfun_api", true], ["pumpfun_roundtrip", true], ["chain_eoa", true]]);
    expect(p?.reasons).toEqual([]);
  });

  it("is unverified when the profile has no EVM wallet", async () => {
    const r = new PumpfunResolver({ fetcher: mockFetch({ [`/users/${SOL}`]: { status: 200, body: user({ canonical_evm_wallet: null }) } }), chain: eoa });
    const p = await r.resolve(SOL);
    expect(p?.level).toBe("unverified");
    expect(p?.evmAddress).toBeNull();
  });

  it("is unverified for the zero address or garbage", async () => {
    for (const bad of ["0x0000000000000000000000000000000000000000", "0x1234", "not-an-address"]) {
      const r = new PumpfunResolver({ fetcher: mockFetch({ [`/users/${SOL}`]: { status: 200, body: user({ canonical_evm_wallet: bad }) } }), chain: eoa });
      const p = await r.resolve(SOL);
      expect(p?.level, bad).toBe("unverified");
      expect(p?.evmAddress).toBeNull();
    }
  });

  it("is unverified when round-trip points to a different account", async () => {
    const r = new PumpfunResolver({ fetcher: mockFetch({ [`/users/${SOL}`]: { status: 200, body: user() }, [`/users/0x8bF55750830c70050C450ea7B840e87fa83F5255`]: { status: 200, body: user({ userId: "someone-else" }) } }), chain: eoa });
    const p = await r.resolve(SOL);
    expect(p?.level).toBe("unverified");
    expect(p?.reportedEvmAddress).toBe("0x8bF55750830c70050C450ea7B840e87fa83F5255");
    expect(p?.evmAddress).toBeNull();
  });

  it("is unverified when round-trip lookup fails", async () => {
    const r = new PumpfunResolver({ fetcher: mockFetch({ [`/users/${SOL}`]: { status: 200, body: user() } }), chain: eoa });
    expect((await r.resolve(SOL))?.level).toBe("unverified");
  });

  it("is unverified when the address is a contract on Robinhood Chain", async () => {
    const r = new PumpfunResolver({ fetcher: mockFetch({ [`/users/${SOL}`]: { status: 200, body: user() }, [`/users/0x8bF55750830c70050C450ea7B840e87fa83F5255`]: { status: 200, body: user() } }), chain: contract });
    const p = await r.resolve(SOL);
    expect(p?.level).toBe("unverified");
    expect(p?.reasons.join(" ")).toMatch(/contract/);
  });

  it("accepts EIP-7702 delegated EOAs (owner can claim to another address)", async () => {
    const delegated = { getCode: async () => "0xef01002e623468c560072e91d7a94a1dcb2eefbdbe69cb" };
    const r = new PumpfunResolver({ fetcher: mockFetch({ [`/users/${SOL}`]: { status: 200, body: user() }, [`/users/0x8bF55750830c70050C450ea7B840e87fa83F5255`]: { status: 200, body: user() } }), chain: delegated });
    const p = await r.resolve(SOL);
    expect(p?.level).toBe("verified");
    expect(p?.sources.find((s) => s.kind === "chain_eoa")?.detail).toMatch(/7702/);
  });

  it("is unverified when the chain check is not run", async () => {
    const r = new PumpfunResolver({ fetcher: mockFetch({ [`/users/${SOL}`]: { status: 200, body: user() }, [`/users/0x8bF55750830c70050C450ea7B840e87fa83F5255`]: { status: 200, body: user() } }) });
    expect((await r.resolve(SOL))?.level).toBe("unverified");
  });

  it("is unverified for banned profiles", async () => {
    const r = new PumpfunResolver({ fetcher: mockFetch({ [`/users/${SOL}`]: { status: 200, body: user({ is_banned: true }) }, [`/users/0x8bF55750830c70050C450ea7B840e87fa83F5255`]: { status: 200, body: user() } }), chain: eoa });
    expect((await r.resolve(SOL))?.level).toBe("unverified");
  });

  it("returns null for unknown profiles and throws on API errors / bad shapes", async () => {
    const r404 = new PumpfunResolver({ fetcher: mockFetch({}), chain: eoa });
    expect(await r404.resolve(SOL)).toBeNull();
    const r500 = new PumpfunResolver({ fetcher: mockFetch({ [`/users/${SOL}`]: { status: 500, body: {} } }), chain: eoa });
    await expect(r500.resolve(SOL)).rejects.toThrow(/500/);
    const rBad = new PumpfunResolver({ fetcher: mockFetch({ [`/users/${SOL}`]: { status: 200, body: { foo: 1 } } }), chain: eoa });
    await expect(rBad.resolve(SOL)).rejects.toThrow(/shape/);
  });

  it("rejects malformed input before calling the API", async () => {
    const r = new PumpfunResolver({ fetcher: mockFetch({}), chain: eoa });
    await expect(r.resolve("../../etc/passwd")).rejects.toThrow(/Invalid/);
  });
});

describe("PumpfunResolver when pump.fun restricts /users/{address} (403 Client not allowed)", () => {
  const blocked = { status: 403, body: { statusCode: 403, message: "Client not allowed" } };
  it("falls back to the public users list and still verifies", async () => {
    const list = [user({ userId: "x1", address: "So1anaOther11111111111111111111111", canonical_svm_wallet: "So1anaOther11111111111111111111111", canonical_evm_wallet: "0x70997970c51812dc3a010c7d01b50e0d17dc79c8" }), user()];
    const r = new PumpfunResolver({ apiBase: "https://blocked-1.invalid", fetcher: mockFetch({ [`/users/${SOL}`]: blocked, "/users?limit=100&offset=0": { status: 200, body: list } }), chain: eoa });
    const p = await r.resolve(SOL);
    expect(p?.level).toBe("verified");
    expect(p?.evmAddress).toBe("0x8bF55750830c70050C450ea7B840e87fa83F5255");
    expect(p?.sources[0].label).toMatch(/public users list/);
    expect(p?.sources[1].label).toMatch(/Reverse lookup/);
  });
  it("returns null when the profile is not in the public list", async () => {
    const r = new PumpfunResolver({ apiBase: "https://blocked-2.invalid", fetcher: mockFetch({ [`/users/${SOL}`]: blocked, "/users?limit=100&offset=0": { status: 200, body: [] } }), chain: eoa });
    expect(await r.resolve(SOL)).toBeNull();
  });
  it("finds profiles by EVM address too", async () => {
    const r = new PumpfunResolver({ apiBase: "https://blocked-3.invalid", fetcher: mockFetch({ "/users?limit=100&offset=0": { status: 200, body: [user()] } }) });
    expect((await r.findInList("0x8BF55750830C70050C450EA7B840E87FA83F5255"))?.userId).toBe("e5f3fa8a-ff9d-49a5-8719-90c556b508a2");
  });
});

describe("PumpfunResolver.listTop", () => {
  it("dedupes and skips banned users", async () => {
    const list = [user(), user(), user({ userId: "b", username: "banned", is_banned: true }), user({ userId: "c", username: "noevm", canonical_evm_wallet: null })];
    const r = new PumpfunResolver({ fetcher: mockFetch({ "/users?limit=10&offset=0": { status: 200, body: list } }) });
    const top = await r.listTop(10, 0);
    expect(top.map((t) => t.username)).toEqual(["EastDandyWave", "noevm"]);
    expect(top[1].reportedEvmAddress).toBeNull();
  });
});

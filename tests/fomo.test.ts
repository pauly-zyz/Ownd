import { beforeEach, describe, expect, it } from "vitest";
import { createClient } from "@libsql/client";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { buildFomoRegistrationMessage, normalizeFomoHandle, resolveFomo, verifyFomoRegistration } from "@/core/resolver/fomo";
import { buildTokenParams } from "@/core/pons/launch";
import { setDbForTests } from "@/db/client";
import * as repo from "@/db/repo";

const owner = privateKeyToAccount(generatePrivateKey());
const other = privateKeyToAccount(generatePrivateKey());
const now = Date.parse("2026-12-01T12:00:00Z");
const issuedAt = "2026-12-01T11:58:00.000Z";
const eoa = { getCode: async () => "0x" };

describe("Fomo handle normalisation", () => {
  it("accepts handles, @handles and profile URLs", () => {
    expect(normalizeFomoHandle("@FrankDegods")).toBe("frankdegods");
    expect(normalizeFomoHandle("https://fomo.family/@frank_d.x?ref=1")).toBe("frank_d.x");
    for (const bad of ["", "a", "../etc", "x".repeat(33), "has space"]) expect(normalizeFomoHandle(bad), bad).toBeNull();
  });
});

describe("Fomo owner registration", () => {
  it("accepts a fresh message signed by the address", async () => {
    const message = buildFomoRegistrationMessage({ handle: "alice", address: owner.address, issuedAt });
    expect(await verifyFomoRegistration({ handle: "@Alice", address: owner.address, message, signature: await owner.signMessage({ message }), now }))
      .toEqual({ ok: true, handle: "alice", address: owner.address });
  });
  it("rejects a signature from another wallet, expired or mismatched messages", async () => {
    const message = buildFomoRegistrationMessage({ handle: "alice", address: owner.address, issuedAt });
    expect((await verifyFomoRegistration({ handle: "alice", address: owner.address, message, signature: await other.signMessage({ message }), now })).ok).toBe(false);
    const old = buildFomoRegistrationMessage({ handle: "alice", address: owner.address, issuedAt: "2026-12-01T10:00:00.000Z" });
    expect(await verifyFomoRegistration({ handle: "alice", address: owner.address, message: old, signature: await owner.signMessage({ message: old }), now })).toEqual({ ok: false, error: "EXPIRED" });
    expect(await verifyFomoRegistration({ handle: "bob", address: owner.address, message, signature: await owner.signMessage({ message }), now })).toEqual({ ok: false, error: "MESSAGE_MISMATCH" });
  });
});

describe("Fomo resolver", () => {
  it("is unverified without a registration", async () => {
    const p = await resolveFomo("alice", null, eoa);
    expect(p.level).toBe("unverified");
    expect(p.evmAddress).toBeNull();
  });
  it("is verified with a registration + EOA, and can be tokenized", async () => {
    const p = await resolveFomo("alice", { handle: "alice", address: owner.address, signature: "0x01", createdAt: "2026-12-01T00:00:00Z" }, eoa);
    expect(p.level).toBe("verified");
    expect(p.evmAddress).toBe(owner.address);
    expect(p.sources.find((s) => s.kind === "fomo_handle_link")?.label).toMatch(/self-attested/);
    const params = buildTokenParams({ profile: p, recipient: owner.address, tierPct: 1, name: "alice", symbol: "ALICE", salt: ("0x" + "11".repeat(32)) as `0x${string}`, expectedEconomics: ("0x" + "22".repeat(32)) as `0x${string}`, duplicates: { existing: [], optedOut: false }, enabledPlatforms: ["pumpfun", "fomo"] });
    expect(params.creatorFeeRecipient).toBe(owner.address);
    expect(params.socials.website).toBe("https://fomo.family/@alice");
  });
  it("contract recipient is refused; EIP-7702 delegated EOA is accepted", async () => {
    const reg = { handle: "alice", address: owner.address, signature: "0x01" as const, createdAt: "x" };
    expect((await resolveFomo("alice", reg, { getCode: async () => "0x6080604052" })).level).toBe("unverified");
    expect((await resolveFomo("alice", reg, { getCode: async () => "0xef01002e623468c560072e91d7a94a1dcb2eefbdbe69cb" })).level).toBe("verified");
  });
});

describe("Fomo registry (DB)", () => {
  beforeEach(() => setDbForTests(createClient({ url: ":memory:" })));
  it("first registration wins; handle and address are unique", async () => {
    expect(await repo.insertFomoRegistration({ handle: "Alice", address: owner.address, message: "m", signature: "0x01" })).toBe(true);
    expect(await repo.insertFomoRegistration({ handle: "alice", address: other.address, message: "m", signature: "0x01" })).toBe(false);
    expect(await repo.insertFomoRegistration({ handle: "bob", address: owner.address, message: "m", signature: "0x01" })).toBe(false);
    expect((await repo.fomoRegistration("ALICE"))?.address).toBe(owner.address.toLowerCase());
    expect(await repo.listFomoRegistrations()).toHaveLength(1);
  });
});

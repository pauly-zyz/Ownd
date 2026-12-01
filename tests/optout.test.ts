import { describe, expect, it } from "vitest";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { buildOptOutMessage, verifyOptOut } from "@/core/optout";

const owner = privateKeyToAccount(generatePrivateKey());
const stranger = privateKeyToAccount(generatePrivateKey());
const now = Date.parse("2026-12-01T12:00:00Z");
const base = { platform: "pumpfun" as const, profileId: "uid-1", username: "alice", address: owner.address };
const msg = (over: Partial<typeof base & { issuedAt: string }> = {}) => buildOptOutMessage({ ...base, issuedAt: "2026-12-01T11:55:00.000Z", ...over });

describe("opt-out verification", () => {
  it("accepts a fresh message signed by the profile's address", async () => {
    const message = msg();
    expect(await verifyOptOut({ ...base, message, signature: await owner.signMessage({ message }), now })).toEqual({ ok: true });
  });
  it("rejects signatures from another wallet", async () => {
    const message = msg();
    expect(await verifyOptOut({ ...base, message, signature: await stranger.signMessage({ message }), now })).toEqual({ ok: false, error: "BAD_SIGNATURE" });
  });
  it("rejects expired messages", async () => {
    const message = msg({ issuedAt: "2026-12-01T10:00:00.000Z" });
    expect(await verifyOptOut({ ...base, message, signature: await owner.signMessage({ message }), now })).toEqual({ ok: false, error: "EXPIRED" });
  });
  it("rejects messages bound to another profile", async () => {
    const message = msg({ profileId: "uid-2" });
    expect(await verifyOptOut({ ...base, message, signature: await owner.signMessage({ message }), now })).toEqual({ ok: false, error: "MESSAGE_MISMATCH" });
  });
});

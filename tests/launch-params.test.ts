import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { getAddress, type Hex } from "viem";
import { assertCalldataRoutesTo, buildLaunchParams, decodeLaunchCalldata, encodeLaunchCalldata, LaunchGuardError, suggestTokenIdentity, type BuildLaunchInput } from "@/core/montra/launch";
import { configIdForTier, creatorSharePct, FEE_TIERS, LAUNCH_SELECTOR, TOTAL_SUPPLY } from "@/core/montra/constants";
import { COMMUNITY_LABEL, NOT_ENDORSED } from "@/core/branding";
import type { ResolvedProfile } from "@/core/resolver/types";

const ADDR = getAddress("0x8bf55750830c70050c450ea7b840e87fa83f5255");
const OTHER = getAddress("0x70997970c51812dc3a010c7d01b50e0d17dc79c8");
const SALT = ("0x" + "ab".repeat(32)) as Hex;

const verified: ResolvedProfile = {
  platform: "pumpfun", profileId: "uid-1", username: "EastDandyWave", avatarUrl: null, followers: 1, xUsername: null,
  primaryWallet: "Fsvp", reportedEvmAddress: ADDR, profileUrl: "https://pump.fun/profile/Fsvp",
  level: "verified", evmAddress: ADDR, sources: [], reasons: [],
};
const base = (over: Partial<BuildLaunchInput> = {}): BuildLaunchInput => ({
  profile: verified, recipient: ADDR, tierPct: 1, name: "EastDandyWave", symbol: "EDW", salt: SALT,
  duplicates: { existing: [], optedOut: false }, ...over,
});
const code = (f: () => unknown) => { try { f(); } catch (e) { return (e as LaunchGuardError).code; } return "NO_THROW"; };

describe("buildLaunchParams guards", () => {
  it("builds params routing 100% of creator fee to the verified address", () => {
    const p = buildLaunchParams(base());
    expect(p.recipients).toEqual([ADDR]);
    expect(p.bps).toEqual([10000n]);
    expect(p.totalSupply).toBe(TOTAL_SUPPLY);
    expect(p.configId).toBe(0n);
    expect(p.meta.description.startsWith(COMMUNITY_LABEL)).toBe(true);
    expect(p.meta.description).toContain(NOT_ENDORSED);
    expect(p.meta.description).not.toMatch(/unofficial/i);
    expect(p.meta.socials[4]).toBe("https://pump.fun/profile/Fsvp");
  });
  it("refuses unverified profiles (rule 1)", () => {
    expect(code(() => buildLaunchParams(base({ profile: { ...verified, level: "unverified" } })))).toBe("UNVERIFIED_RECIPIENT");
    expect(code(() => buildLaunchParams(base({ profile: { ...verified, evmAddress: null } })))).toBe("UNVERIFIED_RECIPIENT");
  });
  it("refuses a recipient different from the verified address", () => {
    expect(code(() => buildLaunchParams(base({ recipient: OTHER })))).toBe("RECIPIENT_MISMATCH");
    expect(code(() => buildLaunchParams(base({ recipient: "0x0000000000000000000000000000000000000000" })))).toBe("INVALID_RECIPIENT");
  });
  it("accepts a lowercase recipient equal to the verified address", () => {
    expect(buildLaunchParams(base({ recipient: ADDR.toLowerCase() as `0x${string}` })).recipients[0]).toBe(ADDR);
  });
  it("refuses already-tokenized and opted-out profiles (rule 2, opt-out)", () => {
    expect(code(() => buildLaunchParams(base({ duplicates: { existing: [{ token: OTHER, source: "onchain" }], optedOut: false } })))).toBe("ALREADY_TOKENIZED");
    expect(code(() => buildLaunchParams(base({ duplicates: { existing: [{ token: OTHER, source: "imitation" }], optedOut: false } })))).toBe("ALREADY_TOKENIZED");
    expect(code(() => buildLaunchParams(base({ duplicates: { existing: [], optedOut: true } })))).toBe("OPTED_OUT");
  });
  it("refuses disabled platforms (Fomo read-only)", () => {
    expect(code(() => buildLaunchParams(base({ profile: { ...verified, platform: "fomo" } })))).toBe("PLATFORM_DISABLED");
  });
  it("maps every tier to the confirmed configId and rejects others", () => {
    expect(FEE_TIERS.map((t) => [t.pct, buildLaunchParams(base({ tierPct: t.pct })).configId])).toEqual([[1, 0n], [2, 1n], [3, 2n], [5, 3n], [10, 4n]]);
    for (const bad of [0, 4, 7, 100, 1.5]) expect(code(() => buildLaunchParams(base({ tierPct: bad })))).toBe("INVALID_TIER");
    expect(creatorSharePct(1)).toBe(0.6);
    expect(creatorSharePct(10)).toBe(9.6);
    expect(() => configIdForTier(4)).toThrow();
  });
  it("validates name/symbol and blocks platform branding (rule 3)", () => {
    expect(code(() => buildLaunchParams(base({ name: "" })))).toBe("INVALID_NAME");
    expect(code(() => buildLaunchParams(base({ name: "x".repeat(33) })))).toBe("INVALID_NAME");
    expect(code(() => buildLaunchParams(base({ symbol: "edw" })))).toBe("INVALID_SYMBOL");
    expect(code(() => buildLaunchParams(base({ symbol: "TOOLONGSYMB" })))).toBe("INVALID_SYMBOL");
    for (const n of ["Pump.fun Official", "pumpfun king", "FOMO token", "Pump Fun"]) expect(code(() => buildLaunchParams(base({ name: n })))).toBe("BRANDING");
    expect(code(() => buildLaunchParams(base({ symbol: "FOMO" })))).toBe("BRANDING");
  });
  it("validates amounts and salt", () => {
    expect(code(() => buildLaunchParams(base({ initialBuyHype: -1n })))).toBe("INVALID_AMOUNT");
    expect(code(() => buildLaunchParams(base({ initialBuyHype: 10n ** 22n })))).toBe("INVALID_AMOUNT");
    expect(code(() => buildLaunchParams(base({ salt: "0x1234" })))).toBe("INVALID_AMOUNT");
  });
});

describe("calldata encoding", () => {
  it("uses the factory selector and round-trips", () => {
    const p = buildLaunchParams(base({ tierPct: 3, initialBuyHype: 5n * 10n ** 17n }));
    const data = encodeLaunchCalldata(p);
    expect(data.slice(0, 10)).toBe(LAUNCH_SELECTOR);
    const d = decodeLaunchCalldata(data);
    expect(d.recipients).toEqual([ADDR]);
    expect(d.configId).toBe(2n);
    expect(d.initialBuyHype).toBe(5n * 10n ** 17n);
    expect(assertCalldataRoutesTo(data, ADDR, 5n * 10n ** 17n).name).toBe("EastDandyWave");
  });
  it("assertCalldataRoutesTo rejects wrong recipient or value", () => {
    const data = encodeLaunchCalldata(buildLaunchParams(base()));
    expect(code(() => assertCalldataRoutesTo(data, OTHER, 0n))).toBe("CALLDATA_MISMATCH");
    expect(code(() => assertCalldataRoutesTo(data, ADDR, 1n))).toBe("CALLDATA_MISMATCH");
  });
  it("decodes a real mainnet launch with the same layout", () => {
    // Real tx 0x457ec51d… on Elysium mainnet (fixture captured 2026-12-01).
    const tx = JSON.parse(readFileSync(new URL("./fixtures/mainnet-launch-0x457ec51d.json", import.meta.url), "utf8"));
    const d = decodeLaunchCalldata(tx.input as Hex);
    expect(d.name).toBe("Savior of Memes");
    expect(d.symbol).toBe("MICROMEME");
    expect(d.configId).toBe(2n);
    expect(d.totalSupply).toBe(TOTAL_SUPPLY);
    expect(d.meta.image).toMatch(/^https:\/\//);
    expect(d.recipients.map((a) => a.toLowerCase())).toEqual(["0x00e476d08c3dff70557e4df9b74e28a0c5580000"]);
    expect(d.bps).toEqual([10000n]);
    // Re-encoding our decoded struct must reproduce the exact on-chain calldata.
    expect(encodeLaunchCalldata(d)).toBe(tx.input);
  });
  it("suggests neutral identities", () => {
    expect(suggestTokenIdentity("EastDandyWave")).toEqual({ name: "EastDandyWave", symbol: "EASTDANDYW" });
    expect(suggestTokenIdentity("$$$")).toEqual({ name: "Profile", symbol: "PROFILE" });
  });
});

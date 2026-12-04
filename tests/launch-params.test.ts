import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { encodeFunctionData, getAddress, type Address, type Hex } from "viem";
import { assertLaunchRoutesTo, buildTokenParams, decodeLaunchTx, encodeLaunchTx, LaunchGuardError, suggestTokenIdentity, type BuildLaunchInput } from "@/core/pons/launch";
import { launchAndBuyAbi } from "@/core/pons/abis";
import { creatorTaxBpsForTier, FEE_TIERS, ownerSharePct, PONS_V2, PROTOCOL_PCT, tradeFeePct } from "@/core/pons/constants";
import { decodeCurveTrade, decodeTokenLaunched } from "@/core/pons/events";
import { quoteCurveBuy, quoteCurveSell, poolIdOf, ponsPoolKey } from "@/core/pons/market";
import { COMMUNITY_LABEL, NOT_ENDORSED } from "@/core/branding";
import type { ResolvedProfile } from "@/core/resolver/types";

const ADDR = getAddress("0x8bf55750830c70050c450ea7b840e87fa83f5255");
const OTHER = getAddress("0x70997970c51812dc3a010c7d01b50e0d17dc79c8");
const LAUNCHER = getAddress("0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc");
const SALT = ("0x" + "ab".repeat(32)) as Hex;
const ECON = ("0x" + "cd".repeat(32)) as Hex;
const FEE = 5n * 10n ** 14n; // 0.0005 ETH

const verified: ResolvedProfile = {
  platform: "pumpfun", profileId: "uid-1", username: "EastDandyWave", avatarUrl: "https://img/a.webp", followers: 1, xUsername: null,
  primaryWallet: "Fsvp", reportedEvmAddress: ADDR, profileUrl: "https://pump.fun/profile/Fsvp",
  level: "verified", evmAddress: ADDR, sources: [], reasons: [],
};
const base = (over: Partial<BuildLaunchInput> = {}): BuildLaunchInput => ({
  profile: verified, recipient: ADDR, tierPct: 2, name: "EastDandyWave", symbol: "EDW", salt: SALT, expectedEconomics: ECON,
  duplicates: { existing: [], optedOut: false }, ...over,
});
const code = (f: () => unknown) => { try { f(); } catch (e) { return (e as LaunchGuardError).code; } return "NO_THROW"; };

describe("buildTokenParams guards", () => {
  it("routes the creator fees to the verified address, no buyback, community statement", () => {
    const p = buildTokenParams(base({ image: "https://img/a.webp" }));
    expect(p.creatorFeeRecipient).toBe(ADDR);
    expect(p.creatorTaxBps).toBe(200);
    expect(p.buybackEnabled).toBe(false);
    expect(p.expectedEconomics).toBe(ECON);
    expect(p.description.startsWith(COMMUNITY_LABEL)).toBe(true);
    expect(p.description).toContain(NOT_ENDORSED);
    expect(p.description).not.toMatch(/unofficial/i);
    expect(p.socials.website).toBe("https://pump.fun/profile/Fsvp");
    expect(p.logo).toBe("https://img/a.webp");
  });
  it("refuses unverified profiles (rule 1)", () => {
    expect(code(() => buildTokenParams(base({ profile: { ...verified, level: "unverified" } })))).toBe("UNVERIFIED_RECIPIENT");
    expect(code(() => buildTokenParams(base({ profile: { ...verified, evmAddress: null } })))).toBe("UNVERIFIED_RECIPIENT");
  });
  it("refuses a recipient different from the verified address", () => {
    expect(code(() => buildTokenParams(base({ recipient: OTHER })))).toBe("RECIPIENT_MISMATCH");
    expect(code(() => buildTokenParams(base({ recipient: "0x0000000000000000000000000000000000000000" })))).toBe("INVALID_RECIPIENT");
  });
  it("accepts a lowercase recipient equal to the verified address", () => {
    expect(buildTokenParams(base({ recipient: ADDR.toLowerCase() as Address })).creatorFeeRecipient).toBe(ADDR);
  });
  it("refuses already-tokenized and opted-out profiles (rule 2, opt-out)", () => {
    expect(code(() => buildTokenParams(base({ duplicates: { existing: [{ token: OTHER, source: "onchain" }], optedOut: false } })))).toBe("ALREADY_TOKENIZED");
    expect(code(() => buildTokenParams(base({ duplicates: { existing: [{ token: OTHER, source: "ownd" }], optedOut: false } })))).toBe("ALREADY_TOKENIZED");
    expect(code(() => buildTokenParams(base({ duplicates: { existing: [], optedOut: true } })))).toBe("OPTED_OUT");
  });
  it("similar-name tokens never block", () => {
    expect(code(() => buildTokenParams(base({ duplicates: { existing: [], optedOut: false, similar: [{ token: OTHER, name: "EastDandyWave", symbol: "EDW" }] } })))).toBe("NO_THROW");
  });
  it("refuses disabled platforms", () => {
    expect(code(() => buildTokenParams(base({ profile: { ...verified, platform: "fomo" } })))).toBe("PLATFORM_DISABLED");
  });
  it("maps every tier to Pons' creator tax and rejects others", () => {
    expect(FEE_TIERS.map((t) => [t.pct, buildTokenParams(base({ tierPct: t.pct })).creatorTaxBps])).toEqual([[0, 0], [1, 100], [2, 200], [3, 300], [5, 500], [10, 1000]]);
    for (const bad of [4, 7, 11, 100, 1.5, -1]) expect(code(() => buildTokenParams(base({ tierPct: bad })))).toBe("INVALID_TIER");
    expect(() => creatorTaxBpsForTier(4)).toThrow();
    expect([tradeFeePct(0), ownerSharePct(0), PROTOCOL_PCT]).toEqual([1, 0.7, 0.3]);
    expect([tradeFeePct(10), ownerSharePct(10)]).toEqual([11, 10.7]);
  });
  it("validates name/symbol and blocks platform branding (rule 3)", () => {
    expect(code(() => buildTokenParams(base({ name: "" })))).toBe("INVALID_NAME");
    expect(code(() => buildTokenParams(base({ name: "x".repeat(33) })))).toBe("INVALID_NAME");
    expect(code(() => buildTokenParams(base({ symbol: "edw" })))).toBe("INVALID_SYMBOL");
    expect(code(() => buildTokenParams(base({ symbol: "TOOLONGSYMB" })))).toBe("INVALID_SYMBOL");
    for (const n of ["Pump.fun Official", "pumpfun king", "FOMO token", "Pump Fun"]) expect(code(() => buildTokenParams(base({ name: n })))).toBe("BRANDING");
    expect(code(() => buildTokenParams(base({ symbol: "FOMO" })))).toBe("BRANDING");
  });
  it("validates salt and pinned terms; drops non-https or oversized logos", () => {
    expect(code(() => buildTokenParams(base({ salt: "0x1234" })))).toBe("INVALID_AMOUNT");
    expect(code(() => buildTokenParams(base({ expectedEconomics: "0x" })))).toBe("INVALID_AMOUNT");
    expect(buildTokenParams(base({ image: "http://insecure/a.png" })).logo).toBe("");
    expect(buildTokenParams(base({ image: "https://x/" + "a".repeat(600) })).logo).toBe("");
  });
});

describe("launch transaction", () => {
  const params = buildTokenParams(base());
  it("without an opening buy: factory.launchToken with exactly the launch fee", () => {
    const tx = encodeLaunchTx({ params, addresses: PONS_V2, launchFee: FEE });
    expect(tx.to).toBe(PONS_V2.factory);
    expect(tx.value).toBe(FEE);
    expect(tx.data.slice(0, 10)).toBe("0xf35abbcf"); // launchToken(TokenParams,uint256,address), found in the deployed bytecode
    const d = assertLaunchRoutesTo(tx, { recipient: ADDR, launchFee: FEE, addresses: PONS_V2, tierPct: 2 });
    expect(d.via).toBe("factory");
    expect(d.params.creatorFeeRecipient).toBe(ADDR);
  });
  it("with an opening buy: launchAndBuy, value = fee + buy, tokens to the launcher", () => {
    const buy = 10n ** 17n;
    const tx = encodeLaunchTx({ params, addresses: PONS_V2, launchFee: FEE, initialBuyWei: buy, launcher: LAUNCHER });
    expect(tx.to).toBe(PONS_V2.launchAndBuy);
    expect(tx.value).toBe(FEE + buy);
    expect(tx.data.slice(0, 10)).toBe("0xf85f8e41");
    const d = assertLaunchRoutesTo(tx, { recipient: ADDR, launchFee: FEE, addresses: PONS_V2, tierPct: 2, launcher: LAUNCHER });
    expect([d.via, d.quoteIn, d.buyRecipient]).toEqual(["launchAndBuy", buy, LAUNCHER]);
    expect(code(() => encodeLaunchTx({ params, addresses: PONS_V2, launchFee: FEE, initialBuyWei: buy }))).toBe("INVALID_AMOUNT");
    expect(code(() => encodeLaunchTx({ params, addresses: PONS_V2, launchFee: FEE, initialBuyWei: 10n ** 21n, launcher: LAUNCHER }))).toBe("INVALID_AMOUNT");
  });
  it("assertLaunchRoutesTo rejects anything that changes the fee route or payment", () => {
    const tx = encodeLaunchTx({ params, addresses: PONS_V2, launchFee: FEE });
    const opts = { recipient: ADDR, launchFee: FEE, addresses: PONS_V2 };
    expect(code(() => assertLaunchRoutesTo(tx, { ...opts, recipient: OTHER }))).toBe("CALLDATA_MISMATCH");
    expect(code(() => assertLaunchRoutesTo({ ...tx, value: FEE + 1n }, opts))).toBe("CALLDATA_MISMATCH");
    expect(code(() => assertLaunchRoutesTo(tx, { ...opts, tierPct: 5 }))).toBe("CALLDATA_MISMATCH");
    expect(code(() => assertLaunchRoutesTo({ ...tx, to: OTHER }, opts))).toBe("CALLDATA_MISMATCH");
    const withBuyback = encodeLaunchTx({ params: { ...params, buybackEnabled: true }, addresses: PONS_V2, launchFee: FEE });
    expect(code(() => assertLaunchRoutesTo(withBuyback, opts))).toBe("CALLDATA_MISMATCH");
    const otherRecipient = encodeLaunchTx({ params: { ...params, creatorFeeRecipient: OTHER }, addresses: PONS_V2, launchFee: FEE });
    expect(code(() => assertLaunchRoutesTo(otherRecipient, opts))).toBe("CALLDATA_MISMATCH");
    const noLabel = encodeLaunchTx({ params: { ...params, description: "Official token" }, addresses: PONS_V2, launchFee: FEE });
    expect(code(() => assertLaunchRoutesTo(noLabel, opts))).toBe("CALLDATA_MISMATCH");
    // launchAndBuy with snipe-tax exemptions or a different buy recipient
    const buy = 10n ** 16n;
    const exempt = { to: PONS_V2.launchAndBuy as Address, value: FEE + buy, data: encodeFunctionData({ abi: launchAndBuyAbi, functionName: "launchAndBuy", args: [params, 0n, "0x0000000000000000000000000000000000000000", buy, 0n, LAUNCHER, [OTHER]] }) };
    expect(code(() => assertLaunchRoutesTo(exempt, opts))).toBe("CALLDATA_MISMATCH");
    const lb = encodeLaunchTx({ params, addresses: PONS_V2, launchFee: FEE, initialBuyWei: buy, launcher: LAUNCHER });
    expect(code(() => assertLaunchRoutesTo(lb, { ...opts, launcher: OTHER }))).toBe("CALLDATA_MISMATCH");
  });
  it("suggests neutral identities", () => {
    expect(suggestTokenIdentity("EastDandyWave")).toEqual({ name: "EastDandyWave", symbol: "EASTDANDYW" });
    expect(suggestTokenIdentity("$$$")).toEqual({ name: "Profile", symbol: "PROFILE" });
  });
});

describe("real mainnet launch (Robinhood Chain, tx 0x624ebe45…)", () => {
  const fx = JSON.parse(readFileSync(new URL("./fixtures/pons-mainnet-launch-0x624ebe45.json", import.meta.url), "utf8"));
  it("decodes with our ABI and re-encodes to the exact on-chain calldata", () => {
    const d = decodeLaunchTx(fx.to, fx.input as Hex, PONS_V2);
    expect(d.via).toBe("launchAndBuy");
    expect(d.params.creatorFeeRecipient.toLowerCase()).toBe("0xba5d7d71d2345eacb24456421cd49b461d05a27c"); // = getLaunchedToken(...).creatorFeeRecipient on chain
    expect(Number(d.params.creatorTaxBps)).toBe(200);
    expect(BigInt(fx.value)).toBe(5n * 10n ** 14n + d.quoteIn);
    const re = encodeFunctionData({ abi: launchAndBuyAbi, functionName: "launchAndBuy", args: [d.params, d.launchConfigId, d.pairToken, d.quoteIn, d.minTokensOut, d.buyRecipient!, d.exemptions] });
    expect(re).toBe(fx.input);
  });
  it("decodes TokenLaunched and CurveBuy events from the receipt", () => {
    const launched = fx.logs.map((l: never) => decodeTokenLaunched({ ...(l as object), blockNumber: BigInt((l as { blockNumber: string }).blockNumber) } as never)).find(Boolean);
    expect(launched.token).toBe("0xBC14cf7579479B904839233fDDE7bB35B1672F80");
    expect(launched.curve).toBe("0xFA952651B5aDeAa003E6e65793996020501d2FD1");
    expect(launched.graduationThreshold).toBe(42n * 10n ** 17n);
    const buy = fx.logs.map((l: never) => decodeCurveTrade({ ...(l as object), blockNumber: BigInt((l as { blockNumber: string }).blockNumber) } as never)).find(Boolean);
    expect(buy.side).toBe("buy");
    expect(buy.tokens > 0n && buy.price > 0).toBe(true);
  });
});

describe("curve maths and pool key", () => {
  const fresh = { quoteReserve: 168n * 10n ** 16n, tokenReserve: 10n ** 27n, sellable: 714_285_714n * 10n ** 18n, feeBps: 100n, creatorTaxBps: 200n };
  it("buy pays fees off the input; sell takes them off the output", () => {
    const b = quoteCurveBuy(fresh, 10n ** 17n);
    expect(b.refund).toBe(0n);
    const noFee = quoteCurveBuy({ ...fresh, feeBps: 0n, creatorTaxBps: 0n }, 10n ** 17n);
    expect(b.tokensOut < noFee.tokensOut).toBe(true);
    expect(quoteCurveSell(fresh, 10n ** 24n) < quoteCurveSell({ ...fresh, feeBps: 0n, creatorTaxBps: 0n }, 10n ** 24n)).toBe(true);
  });
  it("a buy past the sellable supply fills to the edge and refunds the rest", () => {
    const b = quoteCurveBuy({ ...fresh, sellable: 10n ** 24n }, 10n ** 19n);
    expect(b.tokensOut).toBe(10n ** 24n);
    expect(b.refund > 0n && b.spent + b.refund === 10n ** 19n).toBe(true);
  });
  it("snipe tax is capped so the buyer keeps at least 1%", () => {
    const b = quoteCurveBuy({ ...fresh, snipeBps: 9900n }, 10n ** 18n);
    expect(b.tokensOut > 0n).toBe(true);
  });
  it("graduated pool key: ETH is currency0, fee 0, tick spacing 200, Pons hook", () => {
    const k = ponsPoolKey("0xBC14cf7579479B904839233fDDE7bB35B1672F80", PONS_V2.hook);
    expect(k).toEqual({ currency0: "0x0000000000000000000000000000000000000000", currency1: "0xBC14cf7579479B904839233fDDE7bB35B1672F80", fee: 0, tickSpacing: 200, hooks: PONS_V2.hook });
    expect(poolIdOf(k)).toMatch(/^0x[0-9a-f]{64}$/);
  });
});

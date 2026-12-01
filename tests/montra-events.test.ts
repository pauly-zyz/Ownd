import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { getAddress, type Hex } from "viem";
import { decodeLaunchEvent } from "@/core/montra/events";
import { decodeSlot0, hypePerToken, montraPoolKey, poolIdOf } from "@/core/montra/pool";
import { buildSwap, applySlippage } from "@/core/montra/swap";
import { encodeClaim } from "@/core/montra/claim";
import { MONTRA_MAINNET_DEFAULTS } from "@/core/montra/constants";
import { containsBrand } from "@/core/branding";
import { resolveNetwork, MainnetNotAllowedError } from "@/core/chains";

const receipt = JSON.parse(readFileSync(new URL("./fixtures/mainnet-launch-0x457ec51d.receipt.json", import.meta.url), "utf8"));
const launchLog = receipt.logs.find((l: { topics: string[] }) => l.topics[0] === "0x4961817ce3ab7655aeb0a1693c07f08a5b793c56901461b33bb3753758244c6f");

describe("launch event", () => {
  it("decodes the real mainnet launch event", () => {
    const e = decodeLaunchEvent({ ...launchLog, blockNumber: BigInt(launchLog.blockNumber), logIndex: Number(launchLog.logIndex) })!;
    expect(e.token).toBe(getAddress("0xc97b7d346209f6c1b67b7c56048cfab564ab1cee"));
    expect(e.creator).toBe(getAddress("0x06ead1ae88167e1e0cae72c4122e925c57009549"));
    expect(e.feeRecipient.toLowerCase()).toBe("0x00e476d08c3dff70557e4df9b74e28a0c5580000");
    expect(e.configId).toBe(2n);
    expect(e.quoteToken).toBe("0x0000000000000000000000000000000000000000");
    expect(e.totalSupply).toBe(10n ** 27n);
  });
  it("poolIdOf(montraPoolKey(token)) matches the on-chain poolId", () => {
    const e = decodeLaunchEvent({ ...launchLog, blockNumber: 1n, logIndex: 0 })!;
    expect(poolIdOf(montraPoolKey(e.token, MONTRA_MAINNET_DEFAULTS.hook))).toBe(e.poolId);
  });
  it("ignores unrelated logs", () => {
    expect(decodeLaunchEvent({ topics: ["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"], data: "0x", transactionHash: "0x00", blockNumber: 1n, logIndex: 0 } as never)).toBeNull();
  });
});

describe("pool math, swap and claim encoding", () => {
  it("decodes slot0 and price", () => {
    const s = decodeSlot0("0x00000000000000000002973300000000000012fade76317264caa5e4c3a69cf3");
    expect(s.initialized).toBe(true);
    expect(s.tick).toBe(0x29733);
    expect(hypePerToken(s.sqrtPriceX96)).toBeGreaterThan(0);
    expect(decodeSlot0(("0x" + "0".repeat(64)) as Hex).initialized).toBe(false);
    // negative tick
    expect(decodeSlot0(("0x" + "0".repeat(18) + "fffffe" + "0".repeat(39) + "1") as Hex).tick).toBe(-2);
  });
  it("builds buy (payable) and sell (non-payable) swaps", () => {
    const key = montraPoolKey("0xf9ab8098105a40adb98d72197f87d82eb1f63e74" as `0x${string}`, MONTRA_MAINNET_DEFAULTS.hook);
    const buy = buildSwap({ router: MONTRA_MAINNET_DEFAULTS.universalRouter, key, side: "buy", amountIn: 10n, minAmountOut: 1n, deadline: 1n });
    expect(buy.value).toBe(10n);
    expect(buy.data.slice(0, 10)).toBe("0x3593564c");
    const sell = buildSwap({ router: MONTRA_MAINNET_DEFAULTS.universalRouter, key, side: "sell", amountIn: 10n, minAmountOut: 1n, deadline: 1n });
    expect(sell.value).toBe(0n);
    expect(() => buildSwap({ router: MONTRA_MAINNET_DEFAULTS.universalRouter, key, side: "buy", amountIn: 0n, minAmountOut: 0n, deadline: 1n })).toThrow();
    expect(applySlippage(10_000n, 100)).toBe(9_900n);
  });
  it("encodes claim(poolId, to) with the hook selector", () => {
    const d = encodeClaim(("0x" + "11".repeat(32)) as Hex, "0x70997970c51812dc3a010c7d01b50e0d17dc79c8");
    expect(d).toBe("0x96c144f0" + "11".repeat(32) + "00000000000000000000000070997970c51812dc3a010c7d01b50e0d17dc79c8");
  });
});

describe("guards", () => {
  it("blocks mainnet unless explicitly allowed", () => {
    expect(() => resolveNetwork("mainnet")).toThrow(MainnetNotAllowedError);
    expect(resolveNetwork("mainnet", { allowMainnet: true }).chain.id).toBe(99901);
    expect(resolveNetwork(undefined).chain.id).toBe(31337);
    expect(resolveNetwork("testnet").chain.id).toBe(99801);
    expect(() => resolveNetwork("bsc")).toThrow();
  });
  it("detects platform branding", () => {
    for (const s of ["pump.fun", "PUMPFUN", "pump fun", "Fomo", "fomo.family", "pump_fun"]) expect(containsBrand(s), s).toBe(true);
    for (const s of ["pumpkin", "Pump", "EastDandyWave", "FOAM"]) expect(containsBrand(s), s).toBe(false);
  });
});

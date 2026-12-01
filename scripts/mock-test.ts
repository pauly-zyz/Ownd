/** Validates MockMontra against Ownd's own encoder/decoders (runs on the local fork). */
import { createPublicClient, createWalletClient, http, parseEther, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { elysiumFork } from "../src/core/chains";
import { buildLaunchParams, encodeLaunchCalldata } from "../src/core/montra/launch";
import { decodeLaunchEvent } from "../src/core/montra/events";
import { montraPoolKey, poolIdOf } from "../src/core/montra/pool";
import { encodeClaim, readClaimable } from "../src/core/montra/claim";
import { deployMock } from "./deploy-mock";

const A = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
// Fresh random recipient: Hardhat dev accounts may carry EIP-7702 delegations on the forked mainnet.
const R = privateKeyToAccount(generatePrivateKey());
const pub = createPublicClient({ chain: elysiumFork, transport: http() });
const wa = createWalletClient({ chain: elysiumFork, transport: http(), account: A });
const wr = createWalletClient({ chain: elysiumFork, transport: http(), account: R });
const ok = (c: unknown, m: string) => { if (!c) throw new Error("FAIL " + m); console.log("  ✓ " + m); };

await pub.waitForTransactionReceipt({ hash: await wa.sendTransaction({ to: R.address, value: parseEther("1") }) });
const mock = await deployMock("fork");
console.log("mock", mock);
const params = buildLaunchParams({
  profile: { platform: "pumpfun", profileId: "p", username: "mockuser", avatarUrl: null, followers: 0, xUsername: null, primaryWallet: "x", reportedEvmAddress: R.address, profileUrl: null, level: "verified", evmAddress: R.address, sources: [], reasons: [] },
  recipient: R.address, tierPct: 3, name: "Mock User", symbol: "MOCK", salt: ("0x" + "42".repeat(32)) as Hex, initialBuyHype: parseEther("1"), duplicates: { existing: [], optedOut: false },
});
const r = await pub.waitForTransactionReceipt({ hash: await wa.sendTransaction({ to: mock, data: encodeLaunchCalldata(params), value: parseEther("1") }) });
const ev = r.logs.map((l) => decodeLaunchEvent(l)).find(Boolean)!;
ok(ev && ev.feeRecipient === R.address && ev.creator === A.address && ev.configId === 2n, "launch event decodes with Ownd's decoder (recipient, creator, configId)");
ok(poolIdOf(montraPoolKey(ev.token, mock)) === ev.poolId, "poolId matches montraPoolKey(token, mock)");
const c1 = await readClaimable(pub, mock, ev.poolId, A.address);
ok(!c1.ok && c1.error === "NOT_RECIPIENT", "non-recipient claim -> NOT_RECIPIENT");
const c2 = await readClaimable(pub, mock, ev.poolId, R.address);
ok(c2.ok && c2.amount === parseEther("0.01"), "recipient claimable = simulated 1% of initial buy");
const cr = await pub.waitForTransactionReceipt({ hash: await wr.sendTransaction({ to: mock, data: encodeClaim(ev.poolId, R.address) }) });
ok(cr.status === "success" && cr.logs[0].topics[0] === "0x8e516b1bd244658d81db3afcb0a968075b1d535a0e97d62254d5fb333e0e3ec7", "claim emits the Claimed event Ownd indexes");
console.log("MOCK OK");

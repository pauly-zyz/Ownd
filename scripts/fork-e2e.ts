/**
 * End-to-end test on a LOCAL FORK of Elysium mainnet. Sends no transaction to any real network.
 *
 *   1. npm run fork                 (terminal 1: Hardhat fork on :8545, chainId 31337)
 *   2. npm run build && npm run test:fork
 *
 * Flow: explore -> resolve real pump.fun profile -> prepare -> sign (Hardhat dev key, fork only)
 * -> submit -> confirm -> token page -> duplicate refusal -> buy/sell via UniversalRouter ->
 * fee checks -> indexer pass.
 */
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { createPublicClient, createWalletClient, formatEther, http, maxUint256, parseEther, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { elysiumFork, resolveNetwork, MainnetNotAllowedError } from "../src/core/chains";
import { applySlippage, buildSwap, erc20Abi, permit2Abi, quoterAbi } from "../src/core/montra/swap";
import { encodeClaim, readClaimable } from "../src/core/montra/claim";
import { decodeLaunchCalldata } from "../src/core/montra/launch";
import { COMMUNITY_LABEL, NOT_ENDORSED } from "../src/core/branding";

const PORT = 3100;
const BASE = `http://127.0.0.1:${PORT}`;
const RPC = process.env.LOCAL_FORK_RPC_URL ?? "http://127.0.0.1:8545";
// Hardhat's publicly-known dev key #0 — only ever funded on the local fork.
const DEV_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" as const;
const DB = "e2e-fork.db";

const pub = createPublicClient({ chain: elysiumFork, transport: http(RPC, { timeout: 120_000 }) });
const user = privateKeyToAccount(DEV_KEY);
const wallet = createWalletClient({ chain: elysiumFork, transport: http(RPC, { timeout: 120_000 }), account: user });

let passed = 0;
function check(cond: unknown, label: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${label}`);
  passed++;
  console.log(`  ✓ ${label}`);
}
async function rpc(method: string, params: unknown[]) {
  const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result;
}
async function api<T>(path: string, init?: RequestInit): Promise<{ status: number; body: T }> {
  const r = await fetch(BASE + path, { ...init, headers: { "content-type": "application/json" } });
  return { status: r.status, body: (await r.json()) as T };
}

async function main() {
  check((await pub.getChainId()) === 31337, "connected to local fork (chainId 31337)");
  try {
    resolveNetwork("mainnet");
    check(false, "mainnet gate");
  } catch (e) {
    check(e instanceof MainnetNotAllowedError, "mainnet is blocked without ALLOW_MAINNET");
  }

  rmSync(DB, { force: true });
  // Index only from (near) the current head: the server's on-demand catch-up would otherwise
  // replay the whole mainnet history through the fork.
  const headAtStart = await pub.getBlockNumber();
  const env = { ...process.env, NEXT_PUBLIC_NETWORK: "fork", ALLOW_MAINNET: "false", LOCAL_FORK_RPC_URL: RPC, DATABASE_URL: `file:./${DB}`, PORT: String(PORT), INDEXER_START_BLOCK: String(headAtStart - 5n) };
  // Refuse to run against a stale server left on the port.
  try { await fetch(BASE + "/api/tokens"); throw new Error(`port ${PORT} already in use — stop the old server first`); } catch (e) { if ((e as Error).message.includes("already in use")) throw e; }
  const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(PORT)], { env, stdio: ["ignore", "pipe", "pipe"], detached: true });
  server.stderr.on("data", (d) => process.env.E2E_VERBOSE && process.stderr.write(d));
  try {
    for (let i = 0; i < 60; i++) {
      try { if ((await fetch(BASE + "/api/tokens")).ok) break; } catch { /* starting */ }
      await new Promise((r) => setTimeout(r, 1000));
    }

    const { Indexer } = await import("../src/indexer/indexer");
    const { setDbForTests } = await import("../src/db/client");
    const { createClient } = await import("@libsql/client");
    setDbForTests(createClient({ url: `file:./${DB}` }));
    const repo = await import("../src/db/repo");
    const startHead = await pub.getBlockNumber();
    const idx = new Indexer({ client: pub as never, addresses: { factory: "0x38d3ef3a06d18fa3286fb5deafe611be725fcd15", hook: "0x6b1216a40b65c83e9c9e18a562c446697b8cf8ec", poolManager: "0xe2e105d3f7209a9da11f83ccf3e7398a753823f1", universalRouter: "0xa13f7611115752deb2b13813bdde16a5073e4b45", permit2: "0x000000000022d473030f116ddee9f6b43ac78ba3", quoter: "0x379f556c5a748bd7cc9baf0f7a344094ac1814f5", source: "defaults" }, network: "fork", startBlock: startHead - 5n, chunk: 100n, decodeMetadata: true, log: () => {} });

    console.log("\n[0] Indexer: on-demand catch-up");
    // Empty index: the server catches up (bounded) inside the request, then the guard passes and
    // the request fails later on input validation instead of INDEXER_LAG.
    const first = await api<any>("/api/launch/prepare", { method: "POST", body: JSON.stringify({ platform: "pumpfun", id: "x", tierPct: 1, name: "X", symbol: "X", recipient: user.address }) });
    check(first.body.code !== "INDEXER_LAG", `index caught up on demand (request then failed with ${first.status} for the bad input)`);
    await idx.tick();

    console.log("\n[1] Explore + resolve");
    const ex = await api<{ profiles: { username: string; primaryWallet: string; hasEvm: boolean; status: string }[] }>("/api/profiles?platform=pumpfun");
    check(ex.status === 200 && ex.body.profiles.length > 0, `explore returned ${ex.body.profiles.length} pump.fun profiles`);
    const fomo = await api<{ profiles: unknown[]; note: string }>("/api/profiles?platform=fomo");
    check(fomo.status === 200 && /register/.test(fomo.body.note), "Fomo tab lists owner-registered profiles");

    let chosen: { username: string; primaryWallet: string } | null = null;
    let resolved: any = null;
    for (const p of ex.body.profiles.filter((x) => x.hasEvm && x.status === "available").slice(0, 8)) {
      const r = await api<any>(`/api/resolve?platform=pumpfun&id=${p.primaryWallet}`);
      if (r.status === 200 && r.body.canTokenize) { chosen = p; resolved = r.body; break; }
    }
    check(chosen && resolved, `found a verifiable profile: @${chosen?.username}`);
    check(resolved.profile.level === "verified" && resolved.profile.sources.every((s: any) => s.ok), "all verification sources pass (api, round-trip, EOA)");
    const recipient = resolved.profile.evmAddress as Address;
    console.log(`    recipient = ${recipient}`);

    console.log("\n[2] Guards");
    const bad = await api<any>("/api/launch/prepare", { method: "POST", body: JSON.stringify({ platform: "pumpfun", id: chosen.primaryWallet, tierPct: 1, name: "X", symbol: "X", recipient: user.address }) });
    check(bad.status === 422 && bad.body.code === "RECIPIENT_MISMATCH", "refuses a recipient other than the verified address");
    const brand = await api<any>("/api/launch/prepare", { method: "POST", body: JSON.stringify({ platform: "pumpfun", id: chosen.primaryWallet, tierPct: 1, name: "pump.fun official", symbol: "X", recipient }) });
    check(brand.status === 422 && brand.body.code === "BRANDING", "refuses platform branding in the name");
    const tier = await api<any>("/api/launch/prepare", { method: "POST", body: JSON.stringify({ platform: "pumpfun", id: chosen.primaryWallet, tierPct: 4, name: "X", symbol: "X", recipient }) });
    check(tier.status === 422 && tier.body.code === "INVALID_TIER", "refuses unsupported tiers");

    console.log("\n[3] Prepare -> sign -> submit -> confirm");
    const prep = await api<any>("/api/launch/prepare", {
      method: "POST",
      body: JSON.stringify({ platform: "pumpfun", id: chosen.primaryWallet, tierPct: 2, name: resolved.suggested.name, symbol: resolved.suggested.symbol, recipient, initialBuyHype: parseEther("0.5").toString() }),
    });
    check(prep.status === 200, "prepare ok");
    const decoded = decodeLaunchCalldata(prep.body.tx.data);
    check(decoded.recipients.length === 1 && decoded.recipients[0] === recipient && decoded.bps[0] === 10000n, "calldata routes 100% of creator fee to the verified address");
    check(decoded.configId === 1n, "tier 2% -> configId 1");
    check(decoded.meta.description.startsWith(COMMUNITY_LABEL) && decoded.meta.description.includes(NOT_ENDORSED), "description carries the community / non-endorsement statement");
    const hash = await wallet.sendTransaction({ to: prep.body.tx.to, data: prep.body.tx.data, value: BigInt(prep.body.tx.value), gas: 15_000_000n });
    const sub = await api<any>("/api/launch/submit", { method: "POST", body: JSON.stringify({ launchId: prep.body.launchId, txHash: hash }) });
    let st = sub.body;
    for (let i = 0; i < 20 && st.status === "pending"; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      st = (await api<any>(`/api/launch/${prep.body.launchId}`)).body;
    }
    check(st.status === "confirmed" && st.token, `launch confirmed: token ${st.token}`);
    const token = st.token as Address;

    console.log("\n[4] Token page");
    const td = (await api<any>(`/api/token/${token}`)).body;
    check(td.recipient.toLowerCase() === recipient.toLowerCase(), "token page shows the verified recipient");
    check(td.priceHype > 0, `price from PoolManager slot0: ${td.priceHype} HYPE/token`);
    check(td.creator.toLowerCase() === user.address.toLowerCase(), "launcher recorded separately (receives no creator fee)");
    const list = (await api<any[]>("/api/tokens")).body;
    check(list.some((t) => t.token === token), "token listed on /tokens");

    console.log("\n[5] One profile = one token");
    const again = await api<any>(`/api/resolve?platform=pumpfun&id=${chosen.primaryWallet}`);
    check(again.body.canTokenize === false && again.body.duplicates.existing.length > 0, "profile now shows as tokenized");
    const dup = await api<any>("/api/launch/prepare", { method: "POST", body: JSON.stringify({ platform: "pumpfun", id: chosen.primaryWallet, tierPct: 1, name: "Again", symbol: "AGAIN", recipient }) });
    check(dup.status === 422 && dup.body.code === "ALREADY_TOKENIZED", "second launch for the same profile is refused");

    console.log("\n[6] Trade via UniversalRouter");
    const key = td.poolKey;
    const amountIn = parseEther("2");
    const q = await pub.simulateContract({ address: td.quoter, abi: quoterAbi, functionName: "quoteExactInputSingle", args: [{ poolKey: key, zeroForOne: true, exactAmount: amountIn, hookData: "0x" }] });
    const bal0 = await pub.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [user.address] });
    const buy = buildSwap({ router: td.universalRouter, key, side: "buy", amountIn, minAmountOut: applySlippage(q.result[0], 100), deadline: BigInt(Math.floor(Date.now() / 1000) + 86400 * 365) });
    check((await pub.waitForTransactionReceipt({ hash: await wallet.sendTransaction({ ...buy, gas: 3_000_000n }) })).status === "success", "buy succeeded");
    const bal1 = await pub.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [user.address] });
    check(bal1 - bal0 >= applySlippage(q.result[0], 100), `received ${formatEther(bal1 - bal0)} tokens (quote ${formatEther(q.result[0])})`);
    await pub.waitForTransactionReceipt({ hash: await wallet.writeContract({ address: token, abi: erc20Abi, functionName: "approve", args: [td.permit2, maxUint256] }) });
    await pub.waitForTransactionReceipt({ hash: await wallet.writeContract({ address: td.permit2, abi: permit2Abi, functionName: "approve", args: [token, td.universalRouter, (1n << 160n) - 1n, 2 ** 47] }) });
    const sellAmt = (bal1 - bal0) / 2n;
    const qs = await pub.simulateContract({ address: td.quoter, abi: quoterAbi, functionName: "quoteExactInputSingle", args: [{ poolKey: key, zeroForOne: false, exactAmount: sellAmt, hookData: "0x" }] });
    const sell = buildSwap({ router: td.universalRouter, key, side: "sell", amountIn: sellAmt, minAmountOut: applySlippage(qs.result[0], 100), deadline: BigInt(Math.floor(Date.now() / 1000) + 86400 * 365) });
    check((await pub.waitForTransactionReceipt({ hash: await wallet.sendTransaction({ ...sell, gas: 3_000_000n }) })).status === "success", `sell succeeded (~${formatEther(qs.result[0])} HYPE)`);

    console.log("\n[7] Fees");
    const notOwner = await readClaimable(pub, td.hook, td.poolId, user.address);
    check(!notOwner.ok && notOwner.error === "NOT_RECIPIENT", "the launcher cannot claim creator fees");
    const owner = await readClaimable(pub, td.hook, td.poolId, recipient);
    console.log(`    recipient claim simulation: ${owner.ok ? `${formatEther(owner.amount)} HYPE` : `${owner.error} ${owner.detail ?? ""}`}`);
    check(owner.ok && owner.amount > 0n, `recipient has ${owner.ok ? formatEther(owner.amount) : "?"} HYPE claimable`);
    // Execute the claim AS the recipient. Possible only on the fork (hardhat_impersonateAccount).
    await rpc("hardhat_impersonateAccount", [recipient]);
    await rpc("hardhat_setBalance", [recipient, "0x56BC75E2D63100000"]);
    const before = await pub.getBalance({ address: recipient });
    const claimHash = (await rpc("eth_sendTransaction", [{ from: recipient, to: td.hook, data: encodeClaim(td.poolId, recipient), gas: "0x1E8480" }])) as Hex;
    const cr = await pub.waitForTransactionReceipt({ hash: claimHash });
    const after = await pub.getBalance({ address: recipient });
    const gasCost = cr.gasUsed * cr.effectiveGasPrice;
    check(cr.status === "success" && owner.ok && after - before + gasCost === owner.amount, `recipient claimed exactly ${owner.ok ? formatEther(owner.amount) : "?"} HYPE`);
    await rpc("hardhat_stopImpersonatingAccount", [recipient]);
    const owner2 = await readClaimable(pub, td.hook, td.poolId, recipient);
    check(owner2.ok && owner2.amount === 0n, "claimable is 0 after claiming");

    console.log("\n[8] Indexer pass");
    await idx.tick();
    const swaps = await repo.swapsForPool(td.poolId);
    check(swaps.length >= 2, `indexer recorded ${swaps.length} swaps for the Ownd pool`);
    const onchain = await repo.onchainByToken(token);
    check(onchain?.fee_recipient === recipient.toLowerCase() && onchain.name === resolved.suggested.name, "indexer recorded the launch with metadata");
    check((await repo.totalClaimed(td.poolId)) === (owner.ok ? owner.amount : -1n), "indexer recorded the claim");
    const td2 = (await api<any>(`/api/token/${token}`)).body;
    check(BigInt(td2.fees.claimed) === (owner.ok ? owner.amount : -1n) && td2.chart.length >= 2, "token page shows claimed fees + chart data");

    console.log("\n[9] Fomo: owner registration -> tokenize");
    const fomoOwner = privateKeyToAccount(generatePrivateKey());
    const handle = `ownd_e2e_${Date.now().toString(36)}`;
    const unreg = (await api<any>(`/api/resolve?platform=fomo&id=${handle}`)).body;
    check(unreg.profile.level === "unverified" && unreg.canTokenize === false, "unregistered Fomo profile cannot be tokenized");
    const chal = await api<any>(`/api/fomo/register?handle=@${handle}&address=${fomoOwner.address}`);
    check(chal.status === 200 && chal.body.message.includes(`@${handle}`), "registration challenge issued");
    const strangerSig = await user.signMessage({ message: chal.body.message });
    const badReg = await api<any>("/api/fomo/register", { method: "POST", body: JSON.stringify({ handle, address: fomoOwner.address, message: chal.body.message, signature: strangerSig }) });
    check(badReg.status === 401, "registration signed by another wallet is rejected");
    const reg = await api<any>("/api/fomo/register", { method: "POST", body: JSON.stringify({ handle, address: fomoOwner.address, message: chal.body.message, signature: await fomoOwner.signMessage({ message: chal.body.message }) }) });
    check(reg.status === 200, `@${handle} registered to ${fomoOwner.address}`);
    const dupReg = await api<any>(`/api/fomo/register?handle=${handle}&address=${user.address}`);
    check(dupReg.status === 409, "a handle can only be registered once");
    const fx = (await api<any>("/api/profiles?platform=fomo")).body;
    check(fx.profiles.some((p: any) => p.username === handle), "registered profile appears in the Fomo Explore tab");
    const fres = (await api<any>(`/api/resolve?platform=fomo&id=${handle}`)).body;
    check(fres.profile.level === "verified" && fres.canTokenize && fres.profile.evmAddress === fomoOwner.address, "registered Fomo profile is verified and tokenizable");
    await idx.tick();
    const fprep = await api<any>("/api/launch/prepare", { method: "POST", body: JSON.stringify({ platform: "fomo", id: handle, tierPct: 3, name: "E2E Owner", symbol: "EOWNR", recipient: fomoOwner.address }) });
    check(fprep.status === 200 && decodeLaunchCalldata(fprep.body.tx.data).recipients[0] === fomoOwner.address, "Fomo launch calldata routes fees to the registered wallet");
    const fhash = await wallet.sendTransaction({ to: fprep.body.tx.to, data: fprep.body.tx.data, value: 0n, gas: 15_000_000n });
    const fsub = await api<any>("/api/launch/submit", { method: "POST", body: JSON.stringify({ launchId: fprep.body.launchId, txHash: fhash }) });
    let fst = fsub.body;
    for (let i = 0; i < 20 && fst.status === "pending"; i++) { await new Promise((r) => setTimeout(r, 1000)); fst = (await api<any>(`/api/launch/${fprep.body.launchId}`)).body; }
    check(fst.status === "confirmed", `Fomo token launched: ${fst.token}`);
    const ftd = (await api<any>(`/api/token/${fst.token}`)).body;
    check(ftd.recipient === fomoOwner.address && ftd.platform === "fomo", "Fomo token page shows the registered owner as fee recipient");

    console.log(`\nALL PASSED (${passed} checks)`);
  } finally {
    try { process.kill(-server.pid!, "SIGTERM"); } catch { server.kill("SIGTERM"); }
  }
}

main().catch((e) => {
  console.error(`\n${(e as Error).message}`);
  process.exit(1);
});

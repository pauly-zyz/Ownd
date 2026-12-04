/**
 * End-to-end test on a LOCAL FORK of Robinhood Chain mainnet. Sends no transaction to any real network.
 *
 *   1. npm run fork                 (terminal 1: Hardhat fork on :8545, chainId 31337)
 *   2. npm run build && npm run test:fork   (start within a few minutes: the public RPC keeps
 *                                             only ~5,000 blocks (~8 min) of historical state)
 *
 * Flow: explore -> resolve real pump.fun profile -> guards -> prepare (launch + opening buy) ->
 * sign (Hardhat dev key, fork only) -> submit -> confirm -> token page -> duplicate refusal ->
 * curve buy/sell -> sweep -> owner claims from the Pons escrow -> indexer -> Fomo owner
 * registration -> launch -> buy out the curve -> graduation -> Uniswap v4 trade.
 */
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { createPublicClient, createWalletClient, formatEther, http, maxUint256, parseEther, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { robinhoodFork, resolveNetwork, MainnetNotAllowedError } from "../src/core/chains";
import { curveAbi, escrowAbi, factoryAbi, sweepOperatorAbi, tokenAbi } from "../src/core/pons/abis";
import { PONS_V2 } from "../src/core/pons/constants";
import { decodeLaunchTx } from "../src/core/pons/launch";
import { applySlippage, buildV4Swap, permit2Abi, quoteCurveBuy, quoteCurveSell, quoterAbi } from "../src/core/pons/market";
import { COMMUNITY_LABEL, NOT_ENDORSED } from "../src/core/branding";

const PORT = 3100;
const BASE = `http://127.0.0.1:${PORT}`;
const RPC = process.env.LOCAL_FORK_RPC_URL ?? "http://127.0.0.1:8545";
// A throwaway key generated per run and funded only on the local fork (hardhat_setBalance).
// Hardhat's public dev keys are not used: on Robinhood mainnet some carry EIP-7702 delegations
// that reject plain ETH transfers, which would break curve sells on the fork.
const DEV_KEY = generatePrivateKey();
const DB = "e2e-fork.db";

const pub = createPublicClient({ chain: robinhoodFork, transport: http(RPC, { timeout: 120_000 }) });
const user = privateKeyToAccount(DEV_KEY);
const wallet = createWalletClient({ chain: robinhoodFork, transport: http(RPC, { timeout: 120_000 }), account: user });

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
const mined = async (hash: Hex) => (await pub.waitForTransactionReceipt({ hash })).status === "success";
async function curveState(curve: Address, recipient?: Address) {
  const r = (fn: "getReserves" | "sellableTokens" | "feeBps" | "creatorTaxBps") => pub.readContract({ address: curve, abi: curveAbi, functionName: fn });
  const [[quoteReserve, tokenReserve], sellable, feeBps, creatorTaxBps] = (await Promise.all([r("getReserves"), r("sellableTokens"), r("feeBps"), r("creatorTaxBps")])) as [readonly [bigint, bigint], bigint, bigint, bigint];
  const snipeBps = recipient ? await pub.readContract({ address: curve, abi: curveAbi, functionName: "currentSnipeTaxBps", args: [recipient] }) : 0n;
  return { quoteReserve, tokenReserve, sellable, feeBps, creatorTaxBps, snipeBps };
}
async function waitConfirmed(launchId: number, first: any) {
  let st = first;
  for (let i = 0; i < 30 && st.status === "pending"; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    st = (await api<any>(`/api/launch/${launchId}`)).body;
  }
  return st;
}

async function main() {
  check((await pub.getChainId()) === 31337, "connected to local fork (chainId 31337)");
  // The forked Arbitrum-style header has no blob-gas fields; mine one local block so calls run on a full Cancun header.
  await rpc("hardhat_mine", ["0x1"]);
  await rpc("hardhat_setBalance", [user.address, "0x21E19E0C9BAB2400000"]); // 10,000 ETH on the fork only
  try {
    resolveNetwork("mainnet");
    check(false, "mainnet gate");
  } catch (e) {
    check(e instanceof MainnetNotAllowedError, "mainnet is blocked without ALLOW_MAINNET");
  }

  rmSync(DB, { force: true });
  // Index only from (near) the current head: replaying the full launch history through the fork
  // would take far longer than the RPC keeps state.
  const headAtStart = await pub.getBlockNumber();
  const env = { ...process.env, NEXT_PUBLIC_NETWORK: "fork", ALLOW_MAINNET: "false", LOCAL_FORK_RPC_URL: RPC, DATABASE_URL: `file:./${DB}`, TURSO_DATABASE_URL: "", PORT: String(PORT), PONS_INDEXER_START_BLOCK: String(headAtStart - 5n), PONS_INDEXER_CHUNK: "1000" };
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
    const idx = new Indexer({ client: pub as never, addresses: { ...PONS_V2 }, factories: [PONS_V2.factory], network: "fork", startBlock: headAtStart - 5n, chunk: 1000n, decodeMetadata: true, log: () => {} });

    console.log("\n[0] Indexer: on-demand catch-up");
    const first = await api<any>("/api/launch/prepare", { method: "POST", body: JSON.stringify({ platform: "pumpfun", id: "x", tierPct: 2, name: "X", symbol: "X", recipient: user.address }) });
    check(first.body.code !== "INDEXER_LAG", `index caught up on demand (request then failed with ${first.status} for the bad input)`);

    console.log("\n[1] Explore + resolve");
    const ex = await api<{ profiles: { username: string; primaryWallet: string; hasEvm: boolean; status: string }[] }>("/api/profiles?platform=pumpfun");
    check(ex.status === 200 && ex.body.profiles.length > 0, `explore returned ${ex.body.profiles.length} pump.fun profiles`);
    let chosen: { username: string; primaryWallet: string } | null = null;
    let resolved: any = null;
    for (const p of ex.body.profiles.filter((x) => x.hasEvm && x.status === "available").slice(0, 8)) {
      const r = await api<any>(`/api/resolve?platform=pumpfun&id=${p.primaryWallet}`);
      if (r.status === 200 && r.body.canTokenize) { chosen = p; resolved = r.body; break; }
    }
    check(chosen && resolved, `found a verifiable profile: @${chosen?.username}`);
    check(resolved.profile.level === "verified" && resolved.profile.sources.every((s: any) => s.ok), "all verification sources pass (api, round-trip, EOA)");
    check(resolved.tiers.map((t: any) => t.pct).join(",") === "0,1,2,3,5,10" && BigInt(resolved.launchFeeWei) > 0n, `creator-tax tiers 0–10%, launch fee ${formatEther(BigInt(resolved.launchFeeWei))} ETH`);
    const recipient = resolved.profile.evmAddress as Address;
    console.log(`    recipient = ${recipient}`);

    console.log("\n[2] Guards");
    const bad = await api<any>("/api/launch/prepare", { method: "POST", body: JSON.stringify({ platform: "pumpfun", id: chosen.primaryWallet, tierPct: 2, name: "X", symbol: "X", recipient: user.address }) });
    check(bad.status === 422 && bad.body.code === "RECIPIENT_MISMATCH", "refuses a recipient other than the verified address");
    const brand = await api<any>("/api/launch/prepare", { method: "POST", body: JSON.stringify({ platform: "pumpfun", id: chosen.primaryWallet, tierPct: 2, name: "pump.fun official", symbol: "X", recipient }) });
    check(brand.status === 422 && brand.body.code === "BRANDING", "refuses platform branding in the name");
    const tier = await api<any>("/api/launch/prepare", { method: "POST", body: JSON.stringify({ platform: "pumpfun", id: chosen.primaryWallet, tierPct: 4, name: "X", symbol: "X", recipient }) });
    check(tier.status === 422 && tier.body.code === "INVALID_TIER", "refuses unsupported tiers");

    console.log("\n[3] Prepare (launch + opening buy) -> sign -> submit -> confirm");
    const openBuy = parseEther("0.05");
    const prep = await api<any>("/api/launch/prepare", {
      method: "POST",
      body: JSON.stringify({ platform: "pumpfun", id: chosen.primaryWallet, tierPct: 2, name: resolved.suggested.name, symbol: resolved.suggested.symbol, recipient, launcher: user.address, initialBuyWei: openBuy.toString() }),
    });
    check(prep.status === 200, "prepare ok");
    const decoded = decodeLaunchTx(prep.body.tx.to, prep.body.tx.data, PONS_V2);
    check(decoded.via === "launchAndBuy" && decoded.buyRecipient === user.address && decoded.quoteIn === openBuy, "launch + opening buy go through Pons' launch-and-buy router atomically");
    check(decoded.params.creatorFeeRecipient === recipient, "calldata sets creatorFeeRecipient = verified address");
    check(decoded.params.creatorTaxBps === 200 && decoded.params.buybackEnabled === false && decoded.exemptions.length === 0, "2% creator tax, no buyback, no snipe-tax exemptions");
    check(decoded.params.description.startsWith(COMMUNITY_LABEL) && decoded.params.description.includes(NOT_ENDORSED), "description carries the community / non-endorsement statement");
    check(BigInt(prep.body.tx.value) === BigInt(prep.body.launchFeeWei) + openBuy, "value = launch fee + opening buy");
    const hash = await wallet.sendTransaction({ to: prep.body.tx.to, data: prep.body.tx.data, value: BigInt(prep.body.tx.value), gas: 15_000_000n, chain: null });
    const sub = await api<any>("/api/launch/submit", { method: "POST", body: JSON.stringify({ launchId: prep.body.launchId, txHash: hash }) });
    const st = await waitConfirmed(prep.body.launchId, sub.body);
    check(st.status === "confirmed" && st.token, `launch confirmed: token ${st.token}`);
    const token = st.token as Address;
    const lt = await pub.readContract({ address: PONS_V2.factory, abi: factoryAbi, functionName: "getLaunchedToken", args: [token] });
    check(lt.creatorFeeRecipient === recipient && lt.deployer === user.address, "on chain: creatorFeeRecipient = owner, deployer = launcher");
    check((await pub.readContract({ address: token, abi: tokenAbi, functionName: "balanceOf", args: [user.address] })) > 0n, "launcher received the opening buy");

    console.log("\n[4] Token page");
    const tdr = await api<any>(`/api/token/${token}`);
    if (tdr.status !== 200) console.log("    token page error:", tdr.status, JSON.stringify(tdr.body));
    const td = tdr.body;
    check(td.recipient === recipient && !td.recipientChanged, "token page shows the verified recipient");
    check(td.phase === 0 && td.priceEth > 0 && td.curveState, `trading on the bonding curve, price ${td.priceEth} ETH/token`);
    check(td.launcher?.toLowerCase() === user.address.toLowerCase(), "launcher recorded separately (receives no creator fee)");
    check((await api<any[]>("/api/tokens")).body.some((t) => t.token === token), "token listed on /tokens");

    console.log("\n[5] One profile = one token");
    const again = await api<any>(`/api/resolve?platform=pumpfun&id=${chosen.primaryWallet}`);
    check(again.body.canTokenize === false && again.body.duplicates.existing.length > 0, "profile now shows as tokenized");
    const dup = await api<any>("/api/launch/prepare", { method: "POST", body: JSON.stringify({ platform: "pumpfun", id: chosen.primaryWallet, tierPct: 1, name: "Again", symbol: "AGAIN", recipient }) });
    check(dup.status === 422 && dup.body.code === "ALREADY_TOKENIZED", "second launch for the same profile is refused");

    console.log("\n[6] Trade on the bonding curve");
    const curve = td.curve as Address;
    const buyIn = parseEther("0.2");
    const qb = quoteCurveBuy(await curveState(curve, user.address), buyIn);
    const b0 = await pub.readContract({ address: token, abi: tokenAbi, functionName: "balanceOf", args: [user.address] });
    check(await mined(await wallet.writeContract({ address: curve, abi: curveAbi, functionName: "buy", args: [buyIn, applySlippage(qb.tokensOut, 50), user.address], value: buyIn, chain: null })), "curve buy succeeded");
    const b1 = await pub.readContract({ address: token, abi: tokenAbi, functionName: "balanceOf", args: [user.address] });
    check(b1 - b0 === qb.tokensOut, `received exactly the quoted ${formatEther(qb.tokensOut)} tokens (curve maths port is exact)`);
    const sellAmt = (b1 - b0) / 2n;
    await mined(await wallet.writeContract({ address: token, abi: tokenAbi, functionName: "approve", args: [curve, maxUint256], chain: null }));
    const qs = quoteCurveSell(await curveState(curve), sellAmt);
    const e0 = await pub.getBalance({ address: user.address });
    const sellHash = await wallet.writeContract({ address: curve, abi: curveAbi, functionName: "sell", args: [sellAmt, applySlippage(qs, 50), user.address], chain: null });
    const sr = await pub.waitForTransactionReceipt({ hash: sellHash });
    const e1 = await pub.getBalance({ address: user.address });
    check(sr.status === "success" && e1 - e0 + sr.gasUsed * sr.effectiveGasPrice === qs, `curve sell returned exactly the quoted ${formatEther(qs)} ETH`);

    console.log("\n[7] Fees: sweep -> owner claims from the Pons escrow");
    const td2 = (await api<any>(`/api/token/${token}`)).body;
    check(BigInt(td2.fees.pending) > 0n, `owner fees waiting for sweep: ≈${formatEther(BigInt(td2.fees.pending))} ETH`);
    const escrowBefore = await pub.readContract({ address: PONS_V2.escrow, abi: escrowAbi, functionName: "balanceOf", args: [recipient] });
    const launcherBefore = await pub.readContract({ address: PONS_V2.escrow, abi: escrowAbi, functionName: "balanceOf", args: [user.address] });
    // Anyone can trigger a sweep through Pons' public sweep relay (30-min cooldown per curve).
    check(await mined(await wallet.writeContract({ address: PONS_V2.sweepOperator, abi: sweepOperatorAbi, functionName: "sweepCurve", args: [curve], chain: null })), "sweep via Pons' public relay credited the escrow");
    const escrowAfter = await pub.readContract({ address: PONS_V2.escrow, abi: escrowAbi, functionName: "balanceOf", args: [recipient] });
    const credited = escrowAfter - escrowBefore;
    check(credited > 0n, `owner's escrow balance grew by ${formatEther(credited)} ETH`);
    const pendingWas = BigInt(td2.fees.pending);
    check(credited >= (pendingWas * 99n) / 100n && credited <= (pendingWas * 101n) / 100n, "credited amount matches the token page's pending estimate (±1%)");
    check((await pub.readContract({ address: PONS_V2.escrow, abi: escrowAbi, functionName: "balanceOf", args: [user.address] })) === launcherBefore, "the launcher got nothing");
    await rpc("hardhat_impersonateAccount", [recipient]);
    await rpc("hardhat_setBalance", [recipient, "0x56BC75E2D63100000"]);
    // Many Privy wallets carry an EIP-7702 smart-account delegation. On Robinhood mainnet a plain
    // ETH transfer to them succeeds (checked with eth_call), but Hardhat's local EVM can't run the
    // delegate's newer opcodes ("invalid opcode"). Fork-only: clear the delegation so the claim can run.
    const rcptCode = await pub.getCode({ address: recipient });
    if (rcptCode && rcptCode.startsWith("0xef0100")) await rpc("hardhat_setCode", [recipient, "0x"]);
    const before = await pub.getBalance({ address: recipient });
    const claimHash = (await rpc("eth_sendTransaction", [{ from: recipient, to: PONS_V2.escrow, data: "0x4e71d92d", gas: "0x1E8480" }])) as Hex;
    const cr = await pub.waitForTransactionReceipt({ hash: claimHash });
    const after = await pub.getBalance({ address: recipient });
    check(cr.status === "success" && after - before + cr.gasUsed * cr.effectiveGasPrice === escrowAfter, `owner claimed exactly ${formatEther(escrowAfter)} ETH`);
    await rpc("hardhat_stopImpersonatingAccount", [recipient]);
    check((await pub.readContract({ address: PONS_V2.escrow, abi: escrowAbi, functionName: "balanceOf", args: [recipient] })) === 0n, "escrow balance is 0 after claiming");

    console.log("\n[8] Indexer pass");
    await idx.tick();
    const trades = await repo.tradesForToken(token);
    check(trades.length >= 3 && trades.every((t) => t.price > 0), `indexer recorded ${trades.length} curve trades with prices`);
    check((await repo.totalSwept(token)) === credited, "indexer recorded the sweep");
    const row = await repo.chainByToken(token);
    check(row?.fee_recipient === recipient.toLowerCase() && row.creator_tax_bps === 200, "indexer recorded the launch with its fee recipient");
    const td3 = (await api<any>(`/api/token/${token}`)).body;
    check(BigInt(td3.fees.swept) === credited && td3.chart.length >= 2 && td3.trades >= 3, "token page shows credited fees, volume and chart");

    console.log("\n[9] Fomo: owner registration -> tokenize");
    const fomoOwner = privateKeyToAccount(generatePrivateKey());
    const handle = `ownd_e2e_${Date.now().toString(36)}`;
    const unreg = (await api<any>(`/api/resolve?platform=fomo&id=${handle}`)).body;
    check(unreg.profile.level === "unverified" && unreg.canTokenize === false, "unregistered Fomo profile cannot be tokenized");
    const chal = await api<any>(`/api/fomo/register?handle=@${handle}&address=${fomoOwner.address}`);
    check(chal.status === 200 && chal.body.message.includes(`@${handle}`), "registration challenge issued");
    const badReg = await api<any>("/api/fomo/register", { method: "POST", body: JSON.stringify({ handle, address: fomoOwner.address, message: chal.body.message, signature: await user.signMessage({ message: chal.body.message }) }) });
    check(badReg.status === 401, "registration signed by another wallet is rejected");
    const reg = await api<any>("/api/fomo/register", { method: "POST", body: JSON.stringify({ handle, address: fomoOwner.address, message: chal.body.message, signature: await fomoOwner.signMessage({ message: chal.body.message }) }) });
    check(reg.status === 200, `@${handle} registered to ${fomoOwner.address}`);
    const fres = (await api<any>(`/api/resolve?platform=fomo&id=${handle}`)).body;
    check(fres.profile.level === "verified" && fres.canTokenize && fres.profile.evmAddress === fomoOwner.address, "registered Fomo profile is verified and tokenizable");
    const fprep = await api<any>("/api/launch/prepare", { method: "POST", body: JSON.stringify({ platform: "fomo", id: handle, tierPct: 0, name: "E2E Owner", symbol: "EOWNR", recipient: fomoOwner.address, launcher: user.address }) });
    const fdec = fprep.status === 200 ? decodeLaunchTx(fprep.body.tx.to, fprep.body.tx.data, PONS_V2) : null;
    check(fdec?.via === "factory" && fdec.params.creatorFeeRecipient === fomoOwner.address && fdec.params.creatorTaxBps === 0, "no opening buy -> plain factory.launchToken, fees to the registered wallet, 0% tax");
    const fhash = await wallet.sendTransaction({ to: fprep.body.tx.to, data: fprep.body.tx.data, value: BigInt(fprep.body.tx.value), gas: 15_000_000n, chain: null });
    const fst = await waitConfirmed(fprep.body.launchId, (await api<any>("/api/launch/submit", { method: "POST", body: JSON.stringify({ launchId: fprep.body.launchId, txHash: fhash }) })).body);
    check(fst.status === "confirmed", `Fomo token launched: ${fst.token}`);
    const ftoken = fst.token as Address;

    console.log("\n[10] Graduation -> Uniswap v4");
    const ftd = (await api<any>(`/api/token/${ftoken}`)).body;
    const fcurve = ftd.curve as Address;
    const whale = parseEther("6"); // more than the 4.2 ETH threshold; the curve refunds the rest
    check(await mined(await wallet.writeContract({ address: fcurve, abi: curveAbi, functionName: "buy", args: [whale, 0n, user.address], value: whale, chain: null, gas: 15_000_000n })), "a buy fills the rest of the curve");
    let lt2 = await pub.readContract({ address: PONS_V2.factory, abi: factoryAbi, functionName: "getLaunchedToken", args: [ftoken] });
    if (Number(lt2.phase) === 1) {
      check(await mined(await wallet.writeContract({ address: PONS_V2.factory, abi: factoryAbi, functionName: "createGraduatedPool", args: [ftoken], chain: null, gas: 15_000_000n })), "createGraduatedPool (open to anyone)");
      lt2 = await pub.readContract({ address: PONS_V2.factory, abi: factoryAbi, functionName: "getLaunchedToken", args: [ftoken] });
    }
    check(Number(lt2.phase) === 2, "launch is in phase 2 (Uniswap v4 pool live)");
    const gtd = (await api<any>(`/api/token/${ftoken}`)).body;
    check(gtd.phase === 2 && gtd.priceEth > 0, `token page switched to the pool, price ${gtd.priceEth} ETH/token`);
    const v4In = parseEther("0.1");
    const qv = await pub.simulateContract({ address: PONS_V2.quoter, abi: quoterAbi, functionName: "quoteExactInputSingle", args: [{ poolKey: gtd.poolKey, zeroForOne: true, exactAmount: v4In, hookData: "0x" }] });
    const fb0 = await pub.readContract({ address: ftoken, abi: tokenAbi, functionName: "balanceOf", args: [user.address] });
    const v4buy = buildV4Swap({ router: PONS_V2.universalRouter, key: gtd.poolKey, side: "buy", amountIn: v4In, minAmountOut: applySlippage(qv.result[0], 100), deadline: BigInt(Math.floor(Date.now() / 1000) + 86400 * 365) });
    check(await mined(await wallet.sendTransaction({ ...v4buy, gas: 3_000_000n, chain: null })), "Uniswap v4 buy via UniversalRouter succeeded");
    const fb1 = await pub.readContract({ address: ftoken, abi: tokenAbi, functionName: "balanceOf", args: [user.address] });
    check(fb1 - fb0 >= applySlippage(qv.result[0], 100), `received ${formatEther(fb1 - fb0)} tokens (quoted ${formatEther(qv.result[0])})`);
    await mined(await wallet.writeContract({ address: ftoken, abi: tokenAbi, functionName: "approve", args: [PONS_V2.permit2, maxUint256], chain: null }));
    await mined(await wallet.writeContract({ address: PONS_V2.permit2, abi: permit2Abi, functionName: "approve", args: [ftoken, PONS_V2.universalRouter, (1n << 160n) - 1n, 2 ** 47], chain: null }));
    const qvs = await pub.simulateContract({ address: PONS_V2.quoter, abi: quoterAbi, functionName: "quoteExactInputSingle", args: [{ poolKey: gtd.poolKey, zeroForOne: false, exactAmount: (fb1 - fb0) / 2n, hookData: "0x" }] });
    const v4sell = buildV4Swap({ router: PONS_V2.universalRouter, key: gtd.poolKey, side: "sell", amountIn: (fb1 - fb0) / 2n, minAmountOut: applySlippage(qvs.result[0], 100), deadline: BigInt(Math.floor(Date.now() / 1000) + 86400 * 365) });
    check(await mined(await wallet.sendTransaction({ ...v4sell, gas: 3_000_000n, chain: null })), `Uniswap v4 sell succeeded (~${formatEther(qvs.result[0])} ETH)`);
    const gtd2 = (await api<any>(`/api/token/${ftoken}`)).body;
    check(BigInt(gtd2.fees.pending) > 0n, `pool fees accrue for the owner on the hook: ≈${formatEther(BigInt(gtd2.fees.pending))} ETH`);
    await idx.tick();
    const ftrades = await repo.tradesForToken(ftoken);
    check(ftrades.some((t) => t.venue === "curve") && ftrades.some((t) => t.venue === "pool"), `indexer recorded curve and pool trades (${ftrades.length})`);

    console.log(`\nALL PASSED (${passed} checks)`);
  } finally {
    try { process.kill(-server.pid!, "SIGTERM"); } catch { server.kill("SIGTERM"); }
  }
}

main().catch((e) => {
  console.error(`\n${(e as Error).message}`);
  process.exit(1);
});

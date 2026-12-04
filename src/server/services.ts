import { getAddress, isAddress, type Address, type Hex } from "viem";
import { robinhoodMainnet } from "../core/chains";
import { buildOptOutMessage, verifyOptOut } from "../core/optout";
import { curveAbi, escrowAbi, factoryAbi, hookAbi, PHASE, stateViewAbi } from "../core/pons/abis";
import { FEE_TIERS, LAUNCH_CONFIG_ID, ownerSharePct, PAIR_ETH, PROTOCOL_PCT, tradeFeePct } from "../core/pons/constants";
import { assertLaunchRoutesTo, buildTokenParams, encodeLaunchTx, LaunchGuardError, suggestTokenIdentity } from "../core/pons/launch";
import { curveSpotPrice, ethPerTokenFromSqrt, poolIdOf, ponsPoolKey } from "../core/pons/market";
import { buildFomoRegistrationMessage, FOMO_TOKENIZATION_ENABLED, fomoEvmProven, fomoWalletUsable, indexMatches, normalizeFomoHandle, resolveFomo, verifyFomoRegistration } from "../core/resolver/fomo";
import type { Platform, ProfileSummary, ResolvedProfile } from "../core/resolver/types";
import * as repo from "../db/repo";
import { fomoApi, makeIndexer, network, pons, ponsAvailability, publicClient, pumpfun } from "./config";
import type { FomoIndexProfile } from "../core/resolver/fomoapi";

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

export function parsePlatform(p: unknown): Platform {
  if (p === "pumpfun" || p === "fomo") return p;
  throw new HttpError(400, "platform must be pumpfun or fomo");
}

export async function resolveProfile(platform: Platform, id: string): Promise<ResolvedProfile> {
  if (platform === "fomo") {
    const handle = normalizeFomoHandle(id);
    if (!handle) throw new HttpError(400, "Enter a valid Fomo handle (letters, numbers, _ or .).");
    const reg = await repo.fomoRegistration(handle);
    const client = publicClient();
    const index = await fomoIndex(handle);
    return resolveFomo(handle, reg ? { handle: reg.handle, address: getAddress(reg.address), signature: reg.signature as Hex, createdAt: reg.created_at } : null, { getCode: (address) => client.getCode({ address }) }, index);
  }
  const clean = id.trim();
  if (!/^[A-Za-z0-9]{20,64}$/.test(clean) && !/^0x[0-9a-fA-F]{40}$/.test(clean)) {
    throw new HttpError(400, "Enter a pump.fun Solana/EVM address or profile URL (not a username).");
  }
  let p;
  try {
    p = await pumpfun().resolve(clean);
  } catch (e) {
    throw new HttpError(502, `Could not reach the profile source: ${(e as Error).message}`);
  }
  if (!p) throw new HttpError(404, "Profile not found");
  return p;
}

// -------- explore --------
let topCache: { at: number; key: string; data: ProfileSummary[] } | null = null;

export async function exploreProfiles(platform: Platform, offset = 0, limit = 48) {
  if (platform === "fomo") return exploreFomo();
  const key = `${offset}:${limit}`;
  let list: ProfileSummary[];
  if (topCache && topCache.key === key && Date.now() - topCache.at < 5 * 60_000) list = topCache.data;
  else {
    list = await pumpfun().listTop(limit, offset);
    topCache = { at: Date.now(), key, data: list };
    await repo.cacheProfiles(list, offset).catch(() => undefined);
  }
  const opted = await repo.optedOutSet();
  const profiles = [];
  for (const p of list) {
    if (opted.has(`${p.platform}:${p.profileId}`)) continue; // opt-out hides from UI
    const own = await repo.liveLaunchForProfile(p.platform, p.profileId);
    const onchain = p.reportedEvmAddress ? await repo.chainByRecipient(p.reportedEvmAddress) : [];
    profiles.push({
      ...p,
      status: own ? "tokenized" : onchain.length ? "onchain" : "available",
      token: own?.token ?? onchain[0]?.token ?? null,
      hasEvm: !!p.reportedEvmAddress,
    });
  }
  return { platform, profiles };
}

// -------- Fomo index (fomoapi.io) with caching to save credits --------
let fomoBoard: { at: number; data: FomoIndexProfile[] } | null = null;
const FOMO_BOARD_TTL = 3 * 60 * 60_000;
const FOMO_USER_TTL = 24 * 60 * 60_000;

async function fomoLeaderboard(): Promise<FomoIndexProfile[] | null> {
  const api = fomoApi();
  if (!api) return null;
  if (fomoBoard && Date.now() - fomoBoard.at < FOMO_BOARD_TTL) return fomoBoard.data;
  try {
    const data = await api.leaderboard("7d", 60);
    fomoBoard = { at: Date.now(), data };
    await repo.cacheFomoIndex(data).catch(() => undefined);
    return data;
  } catch {
    return fomoBoard?.data ?? null;
  }
}

/** Index record for a handle: leaderboard cache -> DB cache (24h) -> one paid lookup. */
async function fomoIndex(handle: string): Promise<FomoIndexProfile | null> {
  const fromBoard = fomoBoard?.data.find((p) => p.handle === handle);
  if (fromBoard) return fromBoard;
  const cached = await repo.cachedFomoIndex(handle, FOMO_USER_TTL);
  if (cached !== undefined) return cached;
  const api = fomoApi();
  if (!api) return null;
  try {
    const p = await api.user(handle);
    await repo.cacheFomoIndex(p ? [p] : [], p ? undefined : handle).catch(() => undefined);
    return p;
  } catch {
    return null;
  }
}

async function exploreFomo() {
  const [board, regs, opted] = await Promise.all([fomoLeaderboard(), repo.listFomoRegistrations(), repo.optedOutSet()]);
  const regMap = new Map(regs.map((r) => [r.handle, r]));
  const rows: Array<FomoIndexProfile | { handle: string; registeredOnly: true }> = [...(board ?? [])];
  for (const r of regs) if (!rows.some((x) => x.handle === r.handle)) rows.push({ handle: r.handle, registeredOnly: true });
  const profiles = [];
  for (const x of rows) {
    if (opted.has(`fomo:${x.handle}`)) continue;
    const idx = "registeredOnly" in x ? null : x;
    const reg = regMap.get(x.handle) ?? null;
    const evm = reg ? getAddress(reg.address) : idx && fomoWalletUsable(idx) ? idx.evm : null;
    const own = await repo.liveLaunchForProfile("fomo", x.handle);
    const onchain = evm ? await repo.chainByRecipient(evm) : [];
    profiles.push({
      platform: "fomo" as const, profileId: x.handle, username: x.handle, avatarUrl: idx?.avatarUrl ?? null, followers: idx?.followers ?? null,
      xUsername: null, primaryWallet: x.handle, reportedEvmAddress: evm, profileUrl: `https://fomo.family/@${x.handle}`,
      pnlUsd: idx?.pnlUsd ?? null, registered: !!reg, indexVerified: !!(idx && fomoWalletUsable(idx)), indexEvidence: idx ? (fomoEvmProven(idx) ? "holdings" : idx.evidence ?? null) : null, indexMismatch: reg && idx ? indexMatches({ address: getAddress(reg.address) }, idx) === "mismatch" : false,
      status: own ? "tokenized" : onchain.length ? "onchain" : "available", token: own?.token ?? onchain[0]?.token ?? null, hasEvm: !!evm,
    });
  }
  return {
    platform: "fomo" as const,
    profiles,
    note: board
      ? "Fomo profiles, 7-day PnL and wallets come from fomoapi.io, an independent index (Fomo has no public API). Profiles with an indexed wallet can be tokenized now; owners can also register to prove their wallet themselves."
      : "Fomo has no public API and the fomoapi.io index is not configured (FOMOAPI_KEY), so only owner-registered Fomo profiles are listed.",
  };
}

// -------- Fomo registration --------
export async function fomoRegistrationChallenge(handleInput: string, addressInput: string) {
  const handle = normalizeFomoHandle(handleInput);
  if (!handle) throw new HttpError(400, "Enter a valid Fomo handle (letters, numbers, _ or .).");
  if (!isAddress(addressInput, { strict: false })) throw new HttpError(400, "Connect the EVM wallet of your Fomo account first.");
  const address = getAddress(addressInput);
  const existing = await repo.fomoRegistration(handle);
  if (existing) throw new HttpError(409, `@${handle} is already registered to ${getAddress(existing.address)}.`, "ALREADY_REGISTERED");
  const byAddr = await repo.fomoRegistrationByAddress(address);
  if (byAddr) throw new HttpError(409, `This wallet is already registered for @${byAddr.handle}.`, "ADDRESS_TAKEN");
  const index = await fomoIndex(handle);
  if (index?.evm && index.evm.toLowerCase() !== address.toLowerCase()) {
    throw new HttpError(422, `The independent index lists a different EVM wallet for @${handle} (${index.evm}). Connect your Fomo account's EVM wallet.`, "WALLET_MISMATCH");
  }
  const issuedAt = new Date().toISOString();
  return { handle, address, issuedAt, indexed: !!index?.evm, message: buildFomoRegistrationMessage({ handle, address, issuedAt }) };
}

const FOMO_REG_ERRORS = {
  BAD_HANDLE: [400, "Invalid Fomo handle."],
  BAD_ADDRESS: [400, "Invalid address."],
  EXPIRED: [422, "The message expired. Request a new one."],
  MESSAGE_MISMATCH: [422, "The message does not match the handle/address."],
  BAD_SIGNATURE: [401, "The signature does not come from this address."],
} as const;

export async function submitFomoRegistration(body: { handle: unknown; address: unknown; message: unknown; signature: unknown }) {
  if (typeof body.handle !== "string" || typeof body.address !== "string" || typeof body.message !== "string" || typeof body.signature !== "string") throw new HttpError(400, "Invalid input");
  const v = await verifyFomoRegistration({ handle: body.handle, address: body.address, message: body.message, signature: body.signature as Hex });
  if (!v.ok) throw new HttpError(FOMO_REG_ERRORS[v.error][0], FOMO_REG_ERRORS[v.error][1], v.error);
  // Independent cross-check: the indexed wallet for this handle (when known) must be the signer.
  const index = await fomoIndex(v.handle);
  if (index?.evm && index.evm.toLowerCase() !== v.address.toLowerCase()) {
    throw new HttpError(422, `The independent index lists a different EVM wallet for @${v.handle} (${index.evm}). Sign with your Fomo account's EVM wallet.`, "WALLET_MISMATCH");
  }
  // Fees must be claimable: require a plain EOA on the active chain.
  const code = await publicClient().getCode({ address: v.address }).catch(() => "error");
  if (code && code !== "0x" && !/^0xef0100[0-9a-fA-F]{40}$/.test(code)) throw new HttpError(422, "This address is a contract on Robinhood Chain, so it might not be able to claim fees from the Pons escrow.", "NOT_EOA");
  const inserted = await repo.insertFomoRegistration({ handle: v.handle, address: v.address, message: body.message, signature: body.signature as Hex });
  if (!inserted) throw new HttpError(409, "This handle or wallet is already registered.", "ALREADY_REGISTERED");
  return { ok: true, handle: v.handle, address: v.address };
}

// -------- tokenize --------
/** Rule 2 depends on the on-chain index being current (and every launch's recipient read); refuse launches otherwise. */
export async function indexerStatus() {
  const n = network();
  const max = BigInt(process.env.PONS_MAX_INDEXER_LAG_BLOCKS ?? "20000"); // ~33 min at 0.1 s blocks
  const [last, missing, head] = await Promise.all([
    repo.getState(`pons:${n.name}:launches:last`),
    repo.countLaunchesMissingRecipient().catch(() => 0),
    publicClient().getBlockNumber().catch(() => null),
  ]);
  if (head === null) return { synced: false, lag: null, maxLag: Number(max), missingRecipients: missing };
  const lag = last ? head - BigInt(last) : null;
  const lagOk = max === 0n || (lag !== null && lag <= max);
  return { synced: lagOk && missing === 0, lag: lag === null ? null : Number(lag), maxLag: Number(max), missingRecipients: missing };
}

/** Bounded, on-demand index catch-up so tokenization works without a separate always-on worker. */
export async function catchUpIndexer(budgetMs: number) {
  const status = await indexerStatus();
  if (status.synced || !ponsAvailability().available) return status;
  if (status.lag !== null && status.lag > Number(process.env.ONDEMAND_CATCHUP_MAX_BLOCKS ?? "50000000")) return status;
  const idx = await makeIndexer({ deadline: Date.now() + budgetMs });
  try {
    const head = await publicClient().getBlockNumber();
    await idx.scanLaunches(head);
    await idx.fillRecipients();
  } catch {
    // keep the previous state; the guard below still applies
  }
  return indexerStatus();
}

function feeTiers() {
  return FEE_TIERS.map((t) => ({ pct: t.pct, isDefault: !!t.isDefault, tradeFeePct: tradeFeePct(t.pct), ownerPct: ownerSharePct(t.pct), protocolPct: PROTOCOL_PCT }));
}

export async function resolveForTokenize(platform: Platform, id: string) {
  const profile = await resolveProfile(platform, id);
  const duplicates = await repo.duplicateCheck({ platform, profileId: profile.profileId, evmAddress: profile.evmAddress ?? profile.reportedEvmAddress, username: profile.username, avatarUrl: profile.avatarUrl });
  const n = network();
  const enabled = platform === "pumpfun" || FOMO_TOKENIZATION_ENABLED;
  const indexer = await catchUpIndexer(8_000);
  const ponsStatus = ponsAvailability();
  const launchFee = await publicClient().readContract({ address: pons().factory, abi: factoryAbi, functionName: "launchFee" }).catch(() => null);
  return {
    profile,
    duplicates,
    indexer,
    ponsStatus,
    canTokenize: enabled && ponsStatus.available && indexer.synced && profile.level === "verified" && duplicates.existing.length === 0 && !duplicates.optedOut,
    suggested: suggestTokenIdentity(profile.username),
    tiers: feeTiers(),
    launchFeeWei: launchFee?.toString() ?? null,
    network: { name: n.name, chainId: n.chain.id },
    pons: { factory: pons().factory, launchAndBuy: pons().launchAndBuy },
  };
}

export async function prepareLaunch(body: { platform: unknown; id: unknown; tierPct: unknown; name: unknown; symbol: unknown; recipient: unknown; launcher?: unknown; initialBuyWei?: unknown }) {
  const platform = parsePlatform(body.platform);
  if (typeof body.id !== "string" || typeof body.recipient !== "string" || !isAddress(body.recipient, { strict: false })) throw new HttpError(400, "Invalid input");
  const launcher = typeof body.launcher === "string" && isAddress(body.launcher, { strict: false }) ? getAddress(body.launcher) : null;
  const ps = ponsAvailability();
  if (!ps.available) throw new HttpError(503, ps.reason!, "PONS_UNAVAILABLE");
  const idx = await catchUpIndexer(25_000);
  if (!idx.synced) {
    throw new HttpError(503, `The launch index is not in sync (${idx.lag ?? "?"} blocks behind, ${idx.missingRecipients} recipients unread). Tokenization is paused so on-chain duplicate detection stays accurate.`, "INDEXER_LAG");
  }
  // Always re-resolve fresh; never trust client-provided addresses.
  const profile = await resolveProfile(platform, body.id);
  const duplicates = await repo.duplicateCheck({ platform, profileId: profile.profileId, evmAddress: profile.evmAddress ?? profile.reportedEvmAddress, username: profile.username, avatarUrl: profile.avatarUrl });
  const initialBuyWei = BigInt(typeof body.initialBuyWei === "string" && /^\d+$/.test(body.initialBuyWei) ? body.initialBuyWei : "0");
  const client = publicClient();
  const addrs = pons();
  const [launchFee, expectedEconomics, enabledOnChain, launcherAllowed] = await Promise.all([
    client.readContract({ address: addrs.factory, abi: factoryAbi, functionName: "launchFee" }),
    client.readContract({ address: addrs.factory, abi: factoryAbi, functionName: "previewLaunchEconomics", args: [LAUNCH_CONFIG_ID, PAIR_ETH] }),
    client.readContract({ address: addrs.factory, abi: factoryAbi, functionName: "launchEnabled" }).catch(() => true),
    launcher ? client.readContract({ address: addrs.factory, abi: factoryAbi, functionName: "canLaunch", args: [launcher] }).catch(() => true) : Promise.resolve(true),
  ]);
  if (!enabledOnChain && !launcherAllowed) throw new HttpError(503, "Pons has paused public launches. Try again later.", "PONS_PAUSED");
  const salt = (`0x${Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("hex")}`) as Hex;
  let params, tx;
  try {
    params = buildTokenParams({
      profile,
      recipient: getAddress(body.recipient),
      tierPct: Number(body.tierPct),
      name: String(body.name ?? ""),
      symbol: String(body.symbol ?? ""),
      image: profile.avatarUrl ?? "",
      salt,
      expectedEconomics,
      duplicates,
      enabledPlatforms: FOMO_TOKENIZATION_ENABLED ? ["pumpfun", "fomo"] : ["pumpfun"],
    });
    tx = encodeLaunchTx({ params, addresses: addrs, launchFee, initialBuyWei, launcher: launcher ?? undefined });
    assertLaunchRoutesTo(tx, { recipient: profile.evmAddress!, launchFee, addresses: addrs, tierPct: Number(body.tierPct), launcher: launcher ?? undefined });
  } catch (e) {
    if (e instanceof LaunchGuardError) throw new HttpError(422, e.message, e.code);
    throw e;
  }
  const n = network();
  const launchId = await repo.insertPreparedLaunch({
    platform, profileId: profile.profileId, username: profile.username, avatarUrl: profile.avatarUrl, recipient: profile.evmAddress!,
    sources: profile.sources, tierPct: Number(body.tierPct), name: params.name, symbol: params.symbol, network: n.name, launcher,
  });
  return {
    launchId,
    tx: { to: tx.to, data: tx.data, value: tx.value.toString(), chainId: n.chain.id },
    launchFeeWei: launchFee.toString(),
    preview: {
      recipient: profile.evmAddress,
      tierPct: Number(body.tierPct),
      tradeFeePct: tradeFeePct(Number(body.tierPct)),
      ownerPct: ownerSharePct(Number(body.tierPct)),
      protocolPct: PROTOCOL_PCT,
      name: params.name,
      symbol: params.symbol,
      description: params.description,
      logo: params.logo,
      initialBuyWei: initialBuyWei.toString(),
      launchFeeWei: launchFee.toString(),
      via: tx.to === addrs.factory ? "factory" : "launchAndBuy",
    },
  };
}

export async function submitLaunch(body: { launchId: unknown; txHash: unknown }) {
  const id = Number(body.launchId);
  const txHash = String(body.txHash ?? "");
  if (!Number.isInteger(id) || !/^0x[0-9a-fA-F]{64}$/.test(txHash)) throw new HttpError(400, "Invalid input");
  const row = await repo.launchById(id);
  if (!row || row.status !== "prepared") throw new HttpError(409, "Launch is not in the prepared state");
  const client = publicClient();
  const addrs = pons();
  let tx;
  for (let i = 0; i < 10 && !tx; i++) {
    tx = await client.getTransaction({ hash: txHash as Hex }).catch(() => undefined);
    if (!tx) await new Promise((r) => setTimeout(r, 1000));
  }
  if (!tx) throw new HttpError(404, "Transaction not visible on the network yet");
  if (!tx.to) throw new HttpError(422, "Not a launch transaction");
  // Re-check the exact signed calldata routes creator fees to the verified recipient.
  const launchFee = await client.readContract({ address: addrs.factory, abi: factoryAbi, functionName: "launchFee", blockNumber: tx.blockNumber ?? undefined }).catch(() =>
    client.readContract({ address: addrs.factory, abi: factoryAbi, functionName: "launchFee" }),
  );
  try {
    assertLaunchRoutesTo({ to: tx.to, data: tx.input, value: tx.value }, { recipient: row.recipient as Address, launchFee, addresses: addrs, tierPct: row.tier_pct, launcher: tx.from });
  } catch (e) {
    if (e instanceof LaunchGuardError) throw new HttpError(422, e.message, e.code);
    throw e;
  }
  try {
    await repo.markSubmitted(id, txHash as Hex, tx.from);
  } catch {
    throw new HttpError(409, "This profile already has a live token");
  }
  return refreshLaunch(id);
}

/** Confirm a pending launch on demand (same logic as the indexer). */
export async function refreshLaunch(id: number) {
  let row = await repo.launchById(id);
  if (!row) throw new HttpError(404, "Launch not found");
  if (row.status === "pending" && row.tx_hash) {
    const { confirmFromReceipt } = await import("../indexer/indexer");
    if (await confirmFromReceipt(publicClient(), pons(), row).catch(() => null)) row = await repo.launchById(id);
  }
  return { id: row!.id, status: row!.status, token: row!.token, txHash: row!.tx_hash, error: row!.error };
}

// -------- token page --------
const retry = async <T,>(fn: () => Promise<T>, tries = 3): Promise<T> => {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 250 * (i + 1)));
    }
  }
  throw last;
};

function explorerBase() {
  return network().name === "mainnet" ? robinhoodMainnet.blockExplorers.default.url : null;
}

export async function tokenDetails(token: string) {
  if (!isAddress(token, { strict: false })) throw new HttpError(400, "Invalid token address");
  const t = getAddress(token);
  const own = await repo.launchByToken(t);
  if (!own) throw new HttpError(404, "This token was not launched through Ownd");
  if (await repo.isOptedOut(own.platform, own.profile_id)) throw new HttpError(410, "The account owner opted out; this token is hidden on Ownd.");
  const addrs = pons();
  const client = publicClient();
  const lt = await retry(() => client.readContract({ address: addrs.factory, abi: factoryAbi, functionName: "getLaunchedToken", args: [t] }));
  const recipient = getAddress(lt.creatorFeeRecipient);
  const curve = getAddress(lt.curve);
  const poolKey = ponsPoolKey(t, addrs.hook, Number(lt.poolFee), Number(lt.tickSpacing));
  const poolId = poolIdOf(poolKey);
  const phase = Number(lt.phase);
  const cr = (fn: string) => ({ address: curve, abi: curveAbi, functionName: fn }) as const;

  let price: number | null = null;
  let curveState: { quoteReserve: string; tokenReserve: string; sellable: string; feeBps: number; creatorTaxBps: number; raised: string; threshold: string; progress: number } | null = null;
  let pendingOwner = 0n;
  if (phase === PHASE.NotGraduated) {
    const r = await retry(() =>
      client.multicall({
        allowFailure: false,
        contracts: [cr("getReserves"), cr("sellableTokens"), cr("feeBps"), cr("creatorTaxBps"), cr("realQuoteReserve"), cr("graduationThreshold"), cr("quoteFeeBalance"), cr("creatorTaxBalance")] as never,
      }),
    ) as unknown as [readonly [bigint, bigint], bigint, bigint, bigint, bigint, bigint, bigint, bigint];
    const [[qr, tr], sellable, feeBps, taxBps, raised, threshold, feeBal, taxBal] = r;
    price = curveSpotPrice({ quoteReserve: qr, tokenReserve: tr });
    curveState = { quoteReserve: qr.toString(), tokenReserve: tr.toString(), sellable: sellable.toString(), feeBps: Number(feeBps), creatorTaxBps: Number(taxBps), raised: raised.toString(), threshold: threshold.toString(), progress: threshold === 0n ? 0 : Math.min(1, Number(raised) / Number(threshold)) };
    pendingOwner = (feeBal * 7n) / 10n + taxBal; // buybacks are off for Ownd launches
  } else if (phase === PHASE.PoolCreated) {
    const [slot0, pf, pt] = await Promise.all([
      retry(() => client.readContract({ address: addrs.stateView, abi: stateViewAbi, functionName: "getSlot0", args: [poolId] })).catch(() => null),
      client.readContract({ address: addrs.hook, abi: hookAbi, functionName: "pendingFees", args: [poolId, PAIR_ETH] }).catch(() => 0n),
      client.readContract({ address: addrs.hook, abi: hookAbi, functionName: "pendingCreatorTax", args: [poolId, PAIR_ETH] }).catch(() => 0n),
    ]);
    price = slot0 ? ethPerTokenFromSqrt(slot0[0]) : null;
    pendingOwner = (pf * 7n) / 10n + pt;
  }
  const [escrowBalance, swept, trades, stats, pendingChange] = await Promise.all([
    retry(() => client.readContract({ address: addrs.escrow, abi: escrowAbi, functionName: "balanceOf", args: [recipient] })).catch(() => null),
    repo.totalSwept(t),
    repo.tradesForToken(t),
    repo.tradeStats(t),
    client.readContract({ address: addrs.factory, abi: factoryAbi, functionName: "pendingCreatorFeeRecipient", args: [t] }).catch(() => null),
  ]);
  const nowT = Math.floor(Date.now() / 1000);
  const chart = trades.map((x) => ({ t: x.ts ?? 0, price: x.price })).filter((x) => x.t > 0 && x.price > 0);
  if (price && (chart.length === 0 || chart[chart.length - 1].t < nowT - 30)) {
    if (chart.length === 0 && own.confirmed_at) chart.push({ t: Math.floor(Date.parse(own.confirmed_at) / 1000), price });
    chart.push({ t: nowT, price });
  }
  const pending = pendingChange && pendingChange[0] !== "0x0000000000000000000000000000000000000000" ? { recipient: getAddress(pendingChange[0]), effectiveAt: Number(pendingChange[1]), expiresAt: Number(pendingChange[2]) } : null;
  return {
    token: t,
    curve,
    poolId,
    poolKey,
    phase,
    addresses: { universalRouter: addrs.universalRouter, permit2: addrs.permit2, quoter: addrs.quoter, escrow: addrs.escrow, sweepOperator: addrs.sweepOperator, factory: addrs.factory },
    name: own.name,
    symbol: own.symbol,
    platform: own.platform,
    profileId: own.profile_id,
    username: own.username,
    avatarUrl: own.avatar_url,
    recipient,
    verifiedRecipient: getAddress(own.recipient),
    recipientChanged: recipient.toLowerCase() !== own.recipient.toLowerCase(),
    pendingRecipientChange: pending,
    tierPct: Number(lt.creatorTaxBps) / 100,
    tradeFeePct: tradeFeePct(Number(lt.creatorTaxBps) / 100),
    ownerPct: ownerSharePct(Number(lt.creatorTaxBps) / 100),
    status: own.status,
    launcher: own.launcher,
    txHash: own.tx_hash,
    priceEth: price,
    marketCapEth: price ? price * 1e9 : null,
    curveState,
    fees: { swept: swept.toString(), pending: pendingOwner.toString(), earned: (swept + pendingOwner).toString(), escrowBalance: escrowBalance?.toString() ?? null },
    volumeWei: stats.volumeWei.toString(),
    trades: stats.trades,
    chart,
    launchedAt: own.confirmed_at ?? own.created_at,
    explorer: explorerBase(),
    network: network().name,
  };
}

export async function listTokens() {
  const rows = await repo.listOwndTokens();
  return rows.map((r) => ({ token: r.token, name: r.name, symbol: r.symbol, username: r.username, platform: r.platform, avatarUrl: r.avatar_url, tierPct: r.tier_pct, recipient: r.recipient, status: r.status }));
}

// -------- opt-out --------
export async function optOutChallenge(platform: Platform, id: string) {
  const profile = await resolveProfile(platform, id);
  const address = profile.evmAddress ?? profile.reportedEvmAddress;
  if (!address) throw new HttpError(422, "This profile has no EVM address to prove ownership with.");
  const issuedAt = new Date().toISOString();
  return { profileId: profile.profileId, username: profile.username, address, issuedAt, message: buildOptOutMessage({ platform, profileId: profile.profileId, username: profile.username, address, issuedAt }) };
}

const OPT_OUT_ERRORS = {
  EXPIRED: [422, "The message expired. Request a new one."],
  MESSAGE_MISMATCH: [422, "The message does not match this profile."],
  BAD_SIGNATURE: [401, "The signature is not from the profile owner's EVM address."],
} as const;

export async function submitOptOut(body: { platform: unknown; id: unknown; message: unknown; signature: unknown }) {
  const platform = parsePlatform(body.platform);
  if (typeof body.id !== "string" || typeof body.message !== "string" || typeof body.signature !== "string") throw new HttpError(400, "Invalid input");
  const profile = await resolveProfile(platform, body.id);
  // Opt-out is the safe direction, so the platform-reported address is enough (even if not fully verified).
  const address = profile.evmAddress ?? profile.reportedEvmAddress;
  if (!address) throw new HttpError(422, "This profile has no EVM address.");
  const v = await verifyOptOut({ platform, profileId: profile.profileId, username: profile.username, address, message: body.message, signature: body.signature as Hex });
  if (!v.ok) throw new HttpError(OPT_OUT_ERRORS[v.error][0], OPT_OUT_ERRORS[v.error][1], v.error);
  await repo.recordOptOut({ platform, profileId: profile.profileId, address, message: body.message, signature: body.signature as Hex });
  return { ok: true, profileId: profile.profileId };
}

// -------- claim helper --------
export async function claimableFor(address: string) {
  if (!isAddress(address, { strict: false })) throw new HttpError(400, "Invalid address");
  const a = getAddress(address);
  const addrs = pons();
  const client = publicClient();
  const rows = (await repo.listOwndTokens({ includeHidden: true })).filter((r) => r.recipient.toLowerCase() === a.toLowerCase() && r.token);
  const balance = await client.readContract({ address: addrs.escrow, abi: escrowAbi, functionName: "balanceOf", args: [a] });
  const tokens = [];
  for (const r of rows) tokens.push({ token: r.token, curve: r.curve, poolId: r.pool_id, name: r.name, symbol: r.symbol, username: r.username, swept: (await repo.totalSwept(r.token as Address)).toString() });
  return { address: a, escrow: addrs.escrow, sweepOperator: addrs.sweepOperator, escrowBalance: balance.toString(), tokens };
}

// -------- stats (home hero) --------
export async function stats() {
  const tokens = await repo.listOwndTokens();
  let swept = 0n;
  for (const t of tokens) if (t.token) swept += await repo.totalSwept(t.token as Address);
  const fomo = (await repo.listFomoRegistrations()).length;
  return { tokens: tokens.length, fomoRegistered: fomo, feesSweptWei: swept.toString(), network: network().name };
}

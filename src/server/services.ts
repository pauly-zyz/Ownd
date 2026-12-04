import { getAddress, isAddress, type Address, type Hex } from "viem";
import { buildOptOutMessage, verifyOptOut } from "../core/optout";
import { FEE_TIERS, creatorSharePct, MONTRA_PROTOCOL_FEE_PCT } from "../core/montra/constants";
import { assertCalldataRoutesTo, buildLaunchParams, encodeLaunchCalldata, LaunchGuardError, suggestTokenIdentity } from "../core/montra/launch";
import { decodeLaunchEvent } from "../core/montra/events";
import { readClaimable } from "../core/montra/claim";
import { hypePerToken, montraPoolKey, readSlot0 } from "../core/montra/pool";
import { buildFomoRegistrationMessage, FOMO_TOKENIZATION_ENABLED, fomoEvmProven, fomoWalletUsable, indexMatches, normalizeFomoHandle, resolveFomo, verifyFomoRegistration } from "../core/resolver/fomo";
import type { Platform, ProfileSummary, ResolvedProfile } from "../core/resolver/types";
import * as repo from "../db/repo";
import { fomoApi, montra, montraAvailability, network, publicClient, pumpfun } from "./config";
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
    const onchain = p.reportedEvmAddress ? await repo.onchainByRecipient(p.reportedEvmAddress) : [];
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
    const onchain = evm ? await repo.onchainByRecipient(evm) : [];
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
  if (code && code !== "0x") throw new HttpError(422, "This address is not a plain EOA on Elysium (contract or EIP-7702 delegation), so it may not be able to receive fees.", "NOT_EOA");
  const inserted = await repo.insertFomoRegistration({ handle: v.handle, address: v.address, message: body.message, signature: body.signature as Hex });
  if (!inserted) throw new HttpError(409, "This handle or wallet is already registered.", "ALREADY_REGISTERED");
  return { ok: true, handle: v.handle, address: v.address };
}

// -------- tokenize --------
/** Rule 2 depends on the on-chain index being current; refuse launches while it lags. */
export async function indexerStatus() {
  const n = network();
  const max = BigInt(process.env.MAX_INDEXER_LAG_BLOCKS ?? "5000");
  const last = await repo.getState(`${n.name}:launches:last`);
  const head = await publicClient().getBlockNumber().catch(() => null);
  if (head === null) return { synced: false, lag: null, maxLag: Number(max) };
  const lag = last ? head - BigInt(last) : null;
  return { synced: max === 0n || (lag !== null && lag <= max), lag: lag === null ? null : Number(lag), maxLag: Number(max) };
}

/** Bounded, on-demand index catch-up so tokenization works without a separate always-on worker. */
export async function catchUpIndexer(budgetMs: number) {
  const status = await indexerStatus();
  if (status.synced || !montraAvailability().available) return status;
  // Only catch up automatically when the gap is small enough to finish in-request.
  if (status.lag !== null && status.lag > Number(process.env.ONDEMAND_CATCHUP_MAX_BLOCKS ?? "1000000000")) return status;
  const { Indexer } = await import("../indexer/indexer");
  const n = network();
  const idx = new Indexer({
    client: publicClient(),
    addresses: await montra(),
    network: n.name,
    startBlock: BigInt(process.env.INDEXER_START_BLOCK ?? "588000"),
    chunk: BigInt(process.env.INDEXER_CHUNK ?? "50000"),
    decodeMetadata: process.env.INDEXER_DECODE_METADATA !== "false",
    deadline: Date.now() + budgetMs,
    log: () => {},
  });
  try {
    await idx.tick();
  } catch {
    // keep the previous state; the guard below still applies
  }
  return indexerStatus();
}

export async function resolveForTokenize(platform: Platform, id: string) {
  const profile = await resolveProfile(platform, id);
  const duplicates = await repo.duplicateCheck({ platform, profileId: profile.profileId, evmAddress: profile.evmAddress ?? profile.reportedEvmAddress, username: profile.username, avatarUrl: profile.avatarUrl });
  const addrs = await montra();
  const n = network();
  const enabled = platform === "pumpfun" || FOMO_TOKENIZATION_ENABLED;
  const indexer = await catchUpIndexer(8_000);
  const montraStatus = montraAvailability();
  return {
    profile,
    duplicates,
    indexer,
    montraStatus,
    canTokenize: enabled && montraStatus.available && indexer.synced && profile.level === "verified" && duplicates.existing.length === 0 && !duplicates.optedOut,
    suggested: suggestTokenIdentity(profile.username),
    tiers: FEE_TIERS.map((t) => ({ pct: t.pct, isDefault: !!t.isDefault, montraPct: MONTRA_PROTOCOL_FEE_PCT, creatorPct: creatorSharePct(t.pct) })),
    network: { name: n.name, chainId: n.chain.id },
    montra: { factory: addrs.factory, source: addrs.source },
  };
}

export async function prepareLaunch(body: { platform: unknown; id: unknown; tierPct: unknown; name: unknown; symbol: unknown; recipient: unknown; initialBuyHype?: unknown }) {
  const platform = parsePlatform(body.platform);
  if (typeof body.id !== "string" || typeof body.recipient !== "string" || !isAddress(body.recipient, { strict: false })) throw new HttpError(400, "Invalid input");
  const ms = montraAvailability();
  if (!ms.available) throw new HttpError(503, ms.reason!, "MONTRA_UNAVAILABLE");
  const idx = await catchUpIndexer(25_000);
  if (!idx.synced) throw new HttpError(503, `The indexer is not in sync (${idx.lag ?? "?"} blocks behind). Tokenization is paused so on-chain duplicate detection stays accurate.`, "INDEXER_LAG");
  // Always re-resolve fresh; never trust client-provided addresses.
  const profile = await resolveProfile(platform, body.id);
  const duplicates = await repo.duplicateCheck({ platform, profileId: profile.profileId, evmAddress: profile.evmAddress ?? profile.reportedEvmAddress, username: profile.username, avatarUrl: profile.avatarUrl });
  const initialBuyHype = BigInt(typeof body.initialBuyHype === "string" && /^\d+$/.test(body.initialBuyHype) ? body.initialBuyHype : "0");
  const salt = (`0x${Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("hex")}`) as Hex;
  let params;
  try {
    params = buildLaunchParams({
      profile,
      recipient: getAddress(body.recipient),
      tierPct: Number(body.tierPct),
      name: String(body.name ?? ""),
      symbol: String(body.symbol ?? ""),
      image: profile.avatarUrl ?? "",
      initialBuyHype,
      salt,
      duplicates,
      enabledPlatforms: FOMO_TOKENIZATION_ENABLED ? ["pumpfun", "fomo"] : ["pumpfun"],
    });
  } catch (e) {
    if (e instanceof LaunchGuardError) throw new HttpError(422, e.message, e.code);
    throw e;
  }
  const data = encodeLaunchCalldata(params);
  assertCalldataRoutesTo(data, profile.evmAddress!, initialBuyHype);
  const addrs = await montra();
  const n = network();
  const launchId = await repo.insertPreparedLaunch({
    platform, profileId: profile.profileId, username: profile.username, avatarUrl: profile.avatarUrl, recipient: profile.evmAddress!,
    sources: profile.sources, tierPct: Number(body.tierPct), name: params.name, symbol: params.symbol, network: n.name,
  });
  return {
    launchId,
    tx: { to: addrs.factory, data, value: initialBuyHype.toString(), chainId: n.chain.id },
    preview: {
      recipient: profile.evmAddress,
      tierPct: Number(body.tierPct),
      montraPct: MONTRA_PROTOCOL_FEE_PCT,
      creatorPct: creatorSharePct(Number(body.tierPct)),
      name: params.name,
      symbol: params.symbol,
      description: params.meta.description,
      initialBuyHype: initialBuyHype.toString(),
      launchFeeHype: "0",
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
  const addrs = await montra();
  let tx;
  for (let i = 0; i < 10 && !tx; i++) {
    tx = await client.getTransaction({ hash: txHash as Hex }).catch(() => undefined);
    if (!tx) await new Promise((r) => setTimeout(r, 1000));
  }
  if (!tx) throw new HttpError(404, "Transaction not visible on the network yet");
  if (!tx.to || getAddress(tx.to) !== getAddress(addrs.factory)) throw new HttpError(422, "Transaction is not sent to the Montra factory");
  // Re-check the exact signed calldata routes fees to the verified recipient.
  assertCalldataRoutesTo(tx.input, row.recipient as Address, tx.value);
  try {
    await repo.markSubmitted(id, txHash as Hex);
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
    const client = publicClient();
    const addrs = await montra();
    const receipt = await client.getTransactionReceipt({ hash: row.tx_hash as Hex }).catch(() => null);
    if (receipt) {
      if (receipt.status !== "success") await repo.failLaunch(id, "transaction reverted");
      else {
        const ev = receipt.logs.filter((l) => getAddress(l.address) === getAddress(addrs.factory)).map((l) => decodeLaunchEvent(l)).find(Boolean);
        if (!ev) await repo.failLaunch(id, "no launch event");
        else {
          await repo.upsertOnchainLaunch(ev, { name: row.name, symbol: row.symbol });
          const ok = ev.feeRecipient.toLowerCase() === row.recipient.toLowerCase();
          await repo.confirmLaunch(id, ev, ok ? "confirmed" : "mismatch", ok ? undefined : `feeRecipient ${ev.feeRecipient} != ${row.recipient}`);
        }
      }
      row = await repo.launchById(id);
    }
  }
  return { id: row!.id, status: row!.status, token: row!.token, txHash: row!.tx_hash, error: row!.error };
}

// -------- token page --------
export async function tokenDetails(token: string) {
  if (!isAddress(token, { strict: false })) throw new HttpError(400, "Invalid token address");
  const t = getAddress(token);
  const own = await repo.owndLaunchByToken(t);
  if (!own) throw new HttpError(404, "This token was not launched through Ownd");
  const hidden = await repo.isOptedOut(own.platform, own.profile_id);
  if (hidden) throw new HttpError(410, "The account owner opted out; this token is hidden on Ownd.");
  const addrs = await montra();
  const client = publicClient();
  const poolId = own.pool_id as Hex;
  // Retry transient RPC failures (cold starts, batch hiccups) before giving up.
  const retry = async <T,>(fn: () => Promise<T>, ok: (v: T) => boolean = () => true, tries = 3): Promise<T> => {
    let last: unknown;
    for (let i = 0; i < tries; i++) {
      try {
        const v = await fn();
        if (ok(v) || i === tries - 1) return v;
      } catch (e) {
        last = e;
      }
      await new Promise((r) => setTimeout(r, 250 * (i + 1)));
    }
    throw last;
  };
  const [slot0, claimable, claimed, swaps] = await Promise.all([
    retry(() => readSlot0(client, addrs.poolManager, poolId)).catch(() => null),
    retry(() => readClaimable(client, addrs.hook, poolId, own.recipient as Address), (r) => r.ok || r.error === "NOT_RECIPIENT"),
    repo.totalClaimed(poolId),
    repo.swapsForPool(poolId),
  ]);
  const claimableAmt = claimable.ok ? claimable.amount : 0n;
  return {
    token: t,
    poolId,
    poolKey: montraPoolKey(t, addrs.hook),
    universalRouter: addrs.universalRouter,
    permit2: addrs.permit2,
    quoter: addrs.quoter,
    hook: addrs.hook,
    name: own.name,
    symbol: own.symbol,
    platform: own.platform,
    profileId: own.profile_id,
    username: own.username,
    avatarUrl: own.avatar_url,
    recipient: getAddress(own.recipient),
    tierPct: own.tier_pct,
    status: own.status,
    creator: own.creator,
    txHash: own.tx_hash,
    priceHype: slot0 ? hypePerToken(slot0.sqrtPriceX96) : null,
    sqrtPriceX96: slot0?.sqrtPriceX96.toString() ?? null,
    fees: { claimed: claimed.toString(), claimable: claimableAmt.toString(), total: (claimed + claimableAmt).toString(), claimableOk: claimable.ok },
    chart: (() => {
      // Swaps + a "now" point at the current pool price, so the line always spans launch -> now.
      const pts = swaps.map((s) => ({ t: s.ts ?? s.block_number, price: hypePerToken(BigInt(s.sqrt_price_x96)) }));
      const nowP = slot0 ? hypePerToken(slot0.sqrtPriceX96) : null;
      const nowT = Math.floor(Date.now() / 1000);
      if (nowP && (pts.length === 0 || pts[pts.length - 1].t < nowT - 30)) {
        if (pts.length === 0 && own.confirmed_at) pts.push({ t: Math.floor(Date.parse(own.confirmed_at) / 1000), price: nowP });
        pts.push({ t: nowT, price: nowP });
      }
      return pts;
    })(),
    marketCapHype: slot0 ? hypePerToken(slot0.sqrtPriceX96) * 1e9 : null,
    launchedAt: own.confirmed_at ?? own.created_at,
    explorer: network().name === "mainnet" ? "https://elysium.kinetiq.xyz/explorer" : network().name === "testnet" ? "https://elysium.kinetiq.xyz/testnet-explorer" : null,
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
  const rows = (await repo.listOwndTokens({ includeHidden: true })).filter((r) => r.recipient.toLowerCase() === a.toLowerCase() && r.pool_id);
  const addrs = await montra();
  const client = publicClient();
  const out = [];
  for (const r of rows) {
    const c = await readClaimable(client, addrs.hook, r.pool_id as Hex, a);
    out.push({ token: r.token, name: r.name, symbol: r.symbol, username: r.username, poolId: r.pool_id, claimable: c.ok ? c.amount.toString() : "0", claimed: (await repo.totalClaimed(r.pool_id as Hex)).toString() });
  }
  return { address: a, hook: addrs.hook, tokens: out };
}

// -------- stats (home hero) --------
export async function stats() {
  const tokens = await repo.listOwndTokens();
  let claimed = 0n;
  for (const t of tokens) if (t.pool_id) claimed += await repo.totalClaimed(t.pool_id as Hex);
  const fomo = (await repo.listFomoRegistrations()).length;
  return { tokens: tokens.length, fomoRegistered: fomo, feesClaimedWei: claimed.toString(), network: network().name };
}

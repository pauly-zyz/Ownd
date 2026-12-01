import { getAddress, isAddress, type Address, type Hex } from "viem";
import { buildOptOutMessage, verifyOptOut } from "../core/optout";
import { FEE_TIERS, creatorSharePct, MONTRA_PROTOCOL_FEE_PCT } from "../core/montra/constants";
import { assertCalldataRoutesTo, buildLaunchParams, encodeLaunchCalldata, LaunchGuardError, suggestTokenIdentity } from "../core/montra/launch";
import { decodeLaunchEvent } from "../core/montra/events";
import { readClaimable } from "../core/montra/claim";
import { hypePerToken, montraPoolKey, readSlot0 } from "../core/montra/pool";
import { resolveFomoUnverified, FOMO_TOKENIZATION_ENABLED } from "../core/resolver/fomo";
import type { Platform, ProfileSummary, ResolvedProfile } from "../core/resolver/types";
import * as repo from "../db/repo";
import { montra, montraAvailability, network, publicClient, pumpfun } from "./config";

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

export function parsePlatform(p: unknown): Platform {
  if (p === "pumpfun" || p === "fomo") return p;
  throw new HttpError(400, "platform harus pumpfun atau fomo");
}

export async function resolveProfile(platform: Platform, id: string): Promise<ResolvedProfile> {
  if (platform === "fomo") return resolveFomoUnverified(id);
  const clean = id.trim();
  if (!/^[A-Za-z0-9]{20,64}$/.test(clean) && !/^0x[0-9a-fA-F]{40}$/.test(clean)) {
    throw new HttpError(400, "Masukkan alamat Solana/EVM atau URL profil pump.fun (bukan username).");
  }
  let p;
  try {
    p = await pumpfun().resolve(clean);
  } catch (e) {
    throw new HttpError(502, `Gagal menghubungi sumber profil: ${(e as Error).message}`);
  }
  if (!p) throw new HttpError(404, "Profil tidak ditemukan");
  return p;
}

// -------- explore --------
let topCache: { at: number; key: string; data: ProfileSummary[] } | null = null;

export async function exploreProfiles(platform: Platform, offset = 0, limit = 48) {
  if (platform === "fomo") {
    return { platform, profiles: [], note: "Profil Fomo hanya read-only: belum ada sumber resmi untuk alamat EVM, jadi tokenisasi Fomo dinonaktifkan." };
  }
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

export async function resolveForTokenize(platform: Platform, id: string) {
  const profile = await resolveProfile(platform, id);
  const duplicates = await repo.duplicateCheck({ platform, profileId: profile.profileId, evmAddress: profile.evmAddress ?? profile.reportedEvmAddress, username: profile.username, avatarUrl: profile.avatarUrl });
  const addrs = await montra();
  const n = network();
  const enabled = platform === "pumpfun" || FOMO_TOKENIZATION_ENABLED;
  const indexer = await indexerStatus();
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
  if (typeof body.id !== "string" || typeof body.recipient !== "string" || !isAddress(body.recipient, { strict: false })) throw new HttpError(400, "Input tidak valid");
  const ms = montraAvailability();
  if (!ms.available) throw new HttpError(503, ms.reason!, "MONTRA_UNAVAILABLE");
  const idx = await indexerStatus();
  if (!idx.synced) throw new HttpError(503, `Indexer belum sinkron (tertinggal ${idx.lag ?? "?"} blok). Tokenisasi ditunda agar deteksi duplikat on-chain akurat.`, "INDEXER_LAG");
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
  if (!Number.isInteger(id) || !/^0x[0-9a-fA-F]{64}$/.test(txHash)) throw new HttpError(400, "Input tidak valid");
  const row = await repo.launchById(id);
  if (!row || row.status !== "prepared") throw new HttpError(409, "Launch tidak dalam status prepared");
  const client = publicClient();
  const addrs = await montra();
  let tx;
  for (let i = 0; i < 10 && !tx; i++) {
    tx = await client.getTransaction({ hash: txHash as Hex }).catch(() => undefined);
    if (!tx) await new Promise((r) => setTimeout(r, 1000));
  }
  if (!tx) throw new HttpError(404, "Transaksi belum terlihat di jaringan");
  if (!tx.to || getAddress(tx.to) !== getAddress(addrs.factory)) throw new HttpError(422, "Transaksi bukan ke factory Montra");
  // Re-check the exact signed calldata routes fees to the verified recipient.
  assertCalldataRoutesTo(tx.input, row.recipient as Address, tx.value);
  try {
    await repo.markSubmitted(id, txHash as Hex);
  } catch {
    throw new HttpError(409, "Profil ini sudah punya token live");
  }
  return refreshLaunch(id);
}

/** Confirm a pending launch on demand (same logic as the indexer). */
export async function refreshLaunch(id: number) {
  let row = await repo.launchById(id);
  if (!row) throw new HttpError(404, "Launch tidak ditemukan");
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
  if (!isAddress(token, { strict: false })) throw new HttpError(400, "Alamat token tidak valid");
  const t = getAddress(token);
  const own = await repo.owndLaunchByToken(t);
  if (!own) throw new HttpError(404, "Token ini tidak diluncurkan lewat Ownd");
  const hidden = await repo.isOptedOut(own.platform, own.profile_id);
  if (hidden) throw new HttpError(410, "Pemilik akun memilih opt-out; token ini disembunyikan dari Ownd.");
  const addrs = await montra();
  const client = publicClient();
  const poolId = own.pool_id as Hex;
  const [slot0, claimable, claimed, swaps] = await Promise.all([
    readSlot0(client, addrs.poolManager, poolId).catch(() => null),
    readClaimable(client, addrs.hook, poolId, own.recipient as Address),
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
    chart: swaps.map((s) => ({ t: s.ts ?? s.block_number, price: hypePerToken(BigInt(s.sqrt_price_x96)) })),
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
  if (!address) throw new HttpError(422, "Profil ini tidak punya alamat EVM untuk membuktikan kepemilikan.");
  const issuedAt = new Date().toISOString();
  return { profileId: profile.profileId, username: profile.username, address, issuedAt, message: buildOptOutMessage({ platform, profileId: profile.profileId, username: profile.username, address, issuedAt }) };
}

const OPT_OUT_ERRORS = {
  EXPIRED: [422, "Pesan kedaluwarsa. Minta pesan baru."],
  MESSAGE_MISMATCH: [422, "Isi pesan tidak cocok dengan profil."],
  BAD_SIGNATURE: [401, "Tanda tangan tidak berasal dari alamat EVM pemilik profil."],
} as const;

export async function submitOptOut(body: { platform: unknown; id: unknown; message: unknown; signature: unknown }) {
  const platform = parsePlatform(body.platform);
  if (typeof body.id !== "string" || typeof body.message !== "string" || typeof body.signature !== "string") throw new HttpError(400, "Input tidak valid");
  const profile = await resolveProfile(platform, body.id);
  // Opt-out is the safe direction, so the platform-reported address is enough (even if not fully verified).
  const address = profile.evmAddress ?? profile.reportedEvmAddress;
  if (!address) throw new HttpError(422, "Profil ini tidak punya alamat EVM.");
  const v = await verifyOptOut({ platform, profileId: profile.profileId, username: profile.username, address, message: body.message, signature: body.signature as Hex });
  if (!v.ok) throw new HttpError(OPT_OUT_ERRORS[v.error][0], OPT_OUT_ERRORS[v.error][1], v.error);
  await repo.recordOptOut({ platform, profileId: profile.profileId, address, message: body.message, signature: body.signature as Hex });
  return { ok: true, profileId: profile.profileId };
}

// -------- claim helper --------
export async function claimableFor(address: string) {
  if (!isAddress(address, { strict: false })) throw new HttpError(400, "Alamat tidak valid");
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

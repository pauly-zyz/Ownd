import { getAddress, type Address, type Hex } from "viem";
import type { FomoIndexProfile as FomoIndexLike } from "../core/resolver/fomoapi";
import { db, exec, migrate, q } from "./client";
import type { LaunchEvent } from "../core/montra/events";
import type { Platform, ProfileSummary, VerificationSource } from "../core/resolver/types";
import type { DuplicateCheck } from "../core/montra/launch";

const lc = (s: string) => s.toLowerCase();

export interface OwndLaunchRow {
  id: number;
  platform: Platform;
  profile_id: string;
  username: string;
  avatar_url: string | null;
  recipient: string;
  verification: string;
  tier_pct: number;
  name: string;
  symbol: string;
  tx_hash: string | null;
  status: "prepared" | "pending" | "confirmed" | "failed" | "mismatch";
  token: string | null;
  pool_id: string | null;
  creator: string | null;
  network: string;
  created_at: string;
  confirmed_at: string | null;
  error: string | null;
}

export interface OnchainLaunchRow {
  token: string;
  pool_id: string;
  creator: string;
  fee_recipient: string;
  config_id: string;
  quote_token: string;
  initial_buy: string;
  tx_hash: string;
  block_number: number;
  name: string | null;
  symbol: string | null;
  image: string | null;
}

// ---------- on-chain launches ----------
export async function upsertOnchainLaunch(e: LaunchEvent, meta?: { name?: string; symbol?: string; image?: string; description?: string }) {
  await exec(
    `INSERT INTO onchain_launches (token, pool_id, creator, fee_recipient, config_id, quote_token, initial_buy, tx_hash, block_number, log_index, name, symbol, image, description)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(token) DO UPDATE SET name=COALESCE(excluded.name, name), symbol=COALESCE(excluded.symbol, symbol), image=COALESCE(excluded.image, image), description=COALESCE(excluded.description, description)`,
    [lc(e.token), lc(e.poolId), lc(e.creator), lc(e.feeRecipient), e.configId.toString(), lc(e.quoteToken), e.initialBuyHype.toString(), lc(e.txHash), Number(e.blockNumber), e.logIndex,
     meta?.name ?? null, meta?.symbol ?? null, meta?.image ?? null, meta?.description ?? null],
  );
}

/** Batched upsert (one round-trip per call) for fast backfills against remote libsql/Turso. */
export async function upsertOnchainLaunches(items: Array<{ e: LaunchEvent; meta?: { name?: string; symbol?: string; image?: string; description?: string } }>) {
  if (items.length === 0) return;
  await migrate();
  const sql = `INSERT INTO onchain_launches (token, pool_id, creator, fee_recipient, config_id, quote_token, initial_buy, tx_hash, block_number, log_index, name, symbol, image, description)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(token) DO UPDATE SET name=COALESCE(excluded.name, name), symbol=COALESCE(excluded.symbol, symbol), image=COALESCE(excluded.image, image), description=COALESCE(excluded.description, description)`;
  for (let i = 0; i < items.length; i += 500) {
    await db().batch(
      items.slice(i, i + 500).map(({ e, meta }) => ({
        sql,
        args: [lc(e.token), lc(e.poolId), lc(e.creator), lc(e.feeRecipient), e.configId.toString(), lc(e.quoteToken), e.initialBuyHype.toString(), lc(e.txHash), Number(e.blockNumber), e.logIndex,
          meta?.name ?? null, meta?.symbol ?? null, meta?.image ?? null, meta?.description ?? null],
      })),
      "write",
    );
  }
}

export async function onchainByRecipient(addr: Address): Promise<OnchainLaunchRow[]> {
  return q<OnchainLaunchRow>(`SELECT * FROM onchain_launches WHERE fee_recipient = ? ORDER BY block_number`, [lc(addr)]);
}

export async function onchainByToken(token: Address): Promise<OnchainLaunchRow | null> {
  return (await q<OnchainLaunchRow>(`SELECT * FROM onchain_launches WHERE token = ?`, [lc(token)]))[0] ?? null;
}

/**
 * Imitation heuristic (approved policy: third-party tokens that clearly imitate the profile
 * count as "already tokenized"). Matches exact name == handle, or image == profile avatar.
 */
export async function findImitations(p: { username: string; avatarUrl: string | null; excludeTokens?: string[] }): Promise<OnchainLaunchRow[]> {
  const rows = await q<OnchainLaunchRow>(
    `SELECT * FROM onchain_launches WHERE lower(name) = ? OR lower(symbol) = ? OR (image IS NOT NULL AND image <> '' AND image = ?) LIMIT 20`,
    [lc(p.username), lc(p.username), p.avatarUrl ?? "\u0000"],
  );
  const ex = new Set((p.excludeTokens ?? []).map(lc));
  return rows.filter((r) => !ex.has(r.token));
}

// ---------- Ownd launches ----------
export async function insertPreparedLaunch(r: {
  platform: Platform; profileId: string; username: string; avatarUrl: string | null; recipient: Address;
  sources: VerificationSource[]; tierPct: number; name: string; symbol: string; network: string;
}): Promise<number> {
  await exec(
    `INSERT INTO ownd_launches (platform, profile_id, username, avatar_url, recipient, verification, tier_pct, name, symbol, status, network, created_at)
     VALUES (?,?,?,?,?,?,?,?,?, 'prepared', ?, ?)`,
    [r.platform, r.profileId, r.username, r.avatarUrl, lc(r.recipient), JSON.stringify(r.sources), r.tierPct, r.name, r.symbol, r.network, new Date().toISOString()],
  );
  const row = await q<{ id: number }>(`SELECT last_insert_rowid() AS id`);
  return Number(row[0].id);
}

/** Mark a prepared launch as submitted. Fails (unique index) if the profile already has a live token. */
export async function markSubmitted(id: number, txHash: Hex): Promise<void> {
  await exec(`UPDATE ownd_launches SET status='pending', tx_hash=? WHERE id=? AND status='prepared'`, [lc(txHash), id]);
}

export async function launchById(id: number): Promise<OwndLaunchRow | null> {
  return (await q<OwndLaunchRow>(`SELECT * FROM ownd_launches WHERE id = ?`, [id]))[0] ?? null;
}

export async function pendingLaunches(): Promise<OwndLaunchRow[]> {
  return q<OwndLaunchRow>(`SELECT * FROM ownd_launches WHERE status='pending'`);
}

export async function confirmLaunch(id: number, e: LaunchEvent, status: "confirmed" | "mismatch", error?: string) {
  await exec(
    `UPDATE ownd_launches SET status=?, token=?, pool_id=?, creator=?, confirmed_at=?, error=? WHERE id=?`,
    [status, lc(e.token), lc(e.poolId), lc(e.creator), new Date().toISOString(), error ?? null, id],
  );
}

export async function failLaunch(id: number, error: string) {
  await exec(`UPDATE ownd_launches SET status='failed', error=? WHERE id=?`, [error.slice(0, 500), id]);
}

export async function liveLaunchForProfile(platform: Platform, profileId: string): Promise<OwndLaunchRow | null> {
  return (await q<OwndLaunchRow>(`SELECT * FROM ownd_launches WHERE platform=? AND profile_id=? AND status IN ('pending','confirmed','mismatch') LIMIT 1`, [platform, profileId]))[0] ?? null;
}

export async function owndLaunchByToken(token: Address): Promise<OwndLaunchRow | null> {
  return (await q<OwndLaunchRow>(`SELECT * FROM ownd_launches WHERE token = ? LIMIT 1`, [lc(token)]))[0] ?? null;
}

export async function listOwndTokens(opts: { includeHidden?: boolean } = {}): Promise<(OwndLaunchRow & { hidden: number })[]> {
  const rows = await q<OwndLaunchRow & { hidden: number }>(
    `SELECT l.*, CASE WHEN o.profile_id IS NULL THEN 0 ELSE 1 END AS hidden
     FROM ownd_launches l LEFT JOIN opt_outs o ON o.platform=l.platform AND o.profile_id=l.profile_id
     WHERE l.status IN ('confirmed','mismatch') ORDER BY l.confirmed_at DESC`,
  );
  return opts.includeHidden ? rows : rows.filter((r) => !r.hidden);
}

// ---------- duplicates ----------
export async function duplicateCheck(p: { platform: Platform; profileId: string; evmAddress: Address | null; username: string; avatarUrl: string | null }): Promise<DuplicateCheck> {
  const existing: DuplicateCheck["existing"] = [];
  const own = await liveLaunchForProfile(p.platform, p.profileId);
  if (own) existing.push({ token: (own.token ?? own.tx_hash ?? "pending") as Address, source: "ownd" });
  if (p.evmAddress) {
    for (const r of await onchainByRecipient(p.evmAddress)) {
      if (!existing.some((e) => e.token.toLowerCase() === r.token)) existing.push({ token: r.token as Address, source: "onchain" });
    }
  }
  // Same-name tokens are a warning only (owner decision 2026-12-04): rule 2 blocks on Ownd launches
  // and on tokens that actually route fees to the profile's address.
  const similar = (await findImitations({ username: p.username, avatarUrl: p.avatarUrl, excludeTokens: existing.map((e) => e.token) }))
    .map((r) => ({ token: r.token as Address, name: r.name, symbol: r.symbol }));
  return { existing, optedOut: await isOptedOut(p.platform, p.profileId), similar };
}

// ---------- profiles cache ----------
export async function cacheProfiles(list: ProfileSummary[], rankOffset = 0) {
  const now = new Date().toISOString();
  for (const [i, p] of list.entries()) {
    await exec(
      `INSERT INTO profiles (platform, profile_id, username, avatar_url, followers, x_username, primary_wallet, reported_evm, rank, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(platform, profile_id) DO UPDATE SET username=excluded.username, avatar_url=excluded.avatar_url, followers=excluded.followers,
         x_username=excluded.x_username, primary_wallet=excluded.primary_wallet, reported_evm=excluded.reported_evm, rank=excluded.rank, updated_at=excluded.updated_at`,
      [p.platform, p.profileId, p.username, p.avatarUrl, p.followers, p.xUsername, p.primaryWallet, p.reportedEvmAddress ? lc(p.reportedEvmAddress) : null, rankOffset + i + 1, now],
    );
  }
}

// ---------- opt-outs ----------
export async function isOptedOut(platform: Platform, profileId: string): Promise<boolean> {
  return (await q(`SELECT 1 FROM opt_outs WHERE platform=? AND profile_id=?`, [platform, profileId])).length > 0;
}

export async function optedOutSet(): Promise<Set<string>> {
  const rows = await q<{ platform: string; profile_id: string }>(`SELECT platform, profile_id FROM opt_outs`);
  return new Set(rows.map((r) => `${r.platform}:${r.profile_id}`));
}

export async function recordOptOut(r: { platform: Platform; profileId: string; address: Address; message: string; signature: Hex }) {
  await exec(
    `INSERT INTO opt_outs (platform, profile_id, address, message, signature, created_at) VALUES (?,?,?,?,?,?)
     ON CONFLICT(platform, profile_id) DO NOTHING`,
    [r.platform, r.profileId, lc(r.address), r.message, r.signature, new Date().toISOString()],
  );
}

// ---------- fees & swaps ----------
export async function insertClaim(c: { txHash: Hex; logIndex: number; poolId: Hex; recipient: Address; amount: bigint; blockNumber: bigint }) {
  await exec(`INSERT OR IGNORE INTO fee_claims (tx_hash, log_index, pool_id, recipient, amount, block_number) VALUES (?,?,?,?,?,?)`,
    [lc(c.txHash), c.logIndex, lc(c.poolId), lc(c.recipient), c.amount.toString(), Number(c.blockNumber)]);
}

export async function totalClaimed(poolId: Hex): Promise<bigint> {
  const rows = await q<{ amount: string }>(`SELECT amount FROM fee_claims WHERE pool_id = ?`, [lc(poolId)]);
  return rows.reduce((s, r) => s + BigInt(r.amount), 0n);
}

export async function insertSwap(s: { txHash: Hex; logIndex: number; poolId: Hex; amount0: bigint; amount1: bigint; sqrtPriceX96: bigint; blockNumber: bigint; ts: number | null }) {
  await exec(`INSERT OR IGNORE INTO swaps (tx_hash, log_index, pool_id, amount0, amount1, sqrt_price_x96, block_number, ts) VALUES (?,?,?,?,?,?,?,?)`,
    [lc(s.txHash), s.logIndex, lc(s.poolId), s.amount0.toString(), s.amount1.toString(), s.sqrtPriceX96.toString(), Number(s.blockNumber), s.ts]);
}

export async function swapsForPool(poolId: Hex, limit = 1000) {
  return q<{ sqrt_price_x96: string; amount0: string; amount1: string; block_number: number; ts: number | null }>(
    `SELECT sqrt_price_x96, amount0, amount1, block_number, ts FROM swaps WHERE pool_id = ? ORDER BY block_number ASC, log_index ASC LIMIT ?`, [lc(poolId), limit]);
}

export async function owndPoolIds(): Promise<string[]> {
  return (await q<{ pool_id: string }>(`SELECT pool_id FROM ownd_launches WHERE pool_id IS NOT NULL`)).map((r) => r.pool_id);
}

// ---------- indexer state ----------
export async function getState(key: string): Promise<string | null> {
  return (await q<{ value: string }>(`SELECT value FROM indexer_state WHERE key=?`, [key]))[0]?.value ?? null;
}
export async function setState(key: string, value: string) {
  await exec(`INSERT INTO indexer_state (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, [key, value]);
}

// ---------- Fomo registrations ----------
export interface FomoRegistrationRow { handle: string; address: string; message: string; signature: string; created_at: string }

export async function fomoRegistration(handle: string): Promise<FomoRegistrationRow | null> {
  return (await q<FomoRegistrationRow>(`SELECT * FROM fomo_registrations WHERE handle = ?`, [lc(handle)]))[0] ?? null;
}
export async function fomoRegistrationByAddress(address: Address): Promise<FomoRegistrationRow | null> {
  return (await q<FomoRegistrationRow>(`SELECT * FROM fomo_registrations WHERE address = ?`, [lc(address)]))[0] ?? null;
}
export async function listFomoRegistrations(): Promise<FomoRegistrationRow[]> {
  return q<FomoRegistrationRow>(`SELECT * FROM fomo_registrations ORDER BY created_at DESC LIMIT 200`);
}
/** First registration wins; a handle or an address can only be registered once. */
export async function insertFomoRegistration(r: { handle: string; address: Address; message: string; signature: Hex }): Promise<boolean> {
  const n = await exec(`INSERT OR IGNORE INTO fomo_registrations (handle, address, message, signature, created_at) VALUES (?,?,?,?,?)`,
    [lc(r.handle), lc(r.address), r.message, r.signature, new Date().toISOString()]);
  return n > 0;
}

// ---------- Fomo index cache (fomoapi.io) ----------
export async function cacheFomoIndex(list: FomoIndexLike[], notFoundHandle?: string) {
  const now = new Date().toISOString();
  for (const p of list) {
    await exec(
      `INSERT INTO profiles (platform, profile_id, username, avatar_url, followers, x_username, primary_wallet, reported_evm, rank, updated_at)
       VALUES ('fomo',?,?,?,?,NULL,?,?,?,?)
       ON CONFLICT(platform, profile_id) DO UPDATE SET avatar_url=excluded.avatar_url, followers=excluded.followers, primary_wallet=excluded.primary_wallet,
         reported_evm=excluded.reported_evm, rank=excluded.rank, updated_at=excluded.updated_at`,
      [p.handle, p.handle, p.avatarUrl, p.followers, p.solana, p.evm && (p.walletVerified || p.evidence === "provider-claimed" || p.evidence === "onchain-holdings") ? lc(p.evm) : null, p.rank, now],
    );
  }
  if (notFoundHandle) {
    await exec(
      `INSERT INTO profiles (platform, profile_id, username, updated_at) VALUES ('fomo',?,?,?)
       ON CONFLICT(platform, profile_id) DO UPDATE SET reported_evm=NULL, updated_at=excluded.updated_at`,
      [lc(notFoundHandle), lc(notFoundHandle), now],
    );
  }
}

/** undefined = not cached (or stale); null = cached "unknown handle". */
export async function cachedFomoIndex(handle: string, ttlMs: number): Promise<FomoIndexLike | null | undefined> {
  const r = (await q<{ profile_id: string; avatar_url: string | null; followers: number | null; primary_wallet: string | null; reported_evm: string | null; rank: number | null; updated_at: string }>(
    `SELECT * FROM profiles WHERE platform='fomo' AND profile_id=?`, [lc(handle)]))[0];
  if (!r || Date.now() - Date.parse(r.updated_at) > ttlMs) return undefined;
  if (!r.reported_evm) return null;
  return { handle: r.profile_id, userId: null, displayName: null, avatarUrl: r.avatar_url, followers: r.followers, pnlUsd: null, rank: r.rank, evm: getAddress(r.reported_evm), solana: r.primary_wallet, walletVerified: true, evidence: "cache" };
}

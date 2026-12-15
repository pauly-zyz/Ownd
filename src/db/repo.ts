import { getAddress, type Address, type Hex } from "viem";
import type { FomoIndexProfile as FomoIndexLike } from "../core/resolver/fomoapi";
import { db, exec, migrate, q } from "./client";
import type { LaunchEvent } from "../core/pons/events";
import type { Platform, ProfileSummary, VerificationSource } from "../core/resolver/types";
import type { DuplicateCheck } from "../core/pons/launch";

const lc = (s: string) => s.toLowerCase();

export interface LaunchRow {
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
  curve: string | null;
  pool_id: string | null;
  launcher: string | null;
  network: string;
  created_at: string;
  confirmed_at: string | null;
  error: string | null;
}
/** @deprecated name kept for older imports */
export type OwndLaunchRow = LaunchRow;

export interface ChainLaunchRow {
  token: string;
  curve: string;
  deployer: string;
  fee_recipient: string | null;
  pair_token: string;
  factory: string;
  creator_tax_bps: number | null;
  tx_hash: string;
  block_number: number;
  name: string | null;
  symbol: string | null;
  image: string | null;
}

export interface LaunchMeta {
  feeRecipient?: Address | null;
  creatorTaxBps?: number | null;
  name?: string | null;
  symbol?: string | null;
  image?: string | null;
}

// ---------- on-chain launches ----------
const UPSERT_LAUNCH = `INSERT INTO chain_launches (token, curve, deployer, fee_recipient, pair_token, factory, creator_tax_bps, tx_hash, block_number, log_index, name, symbol, image)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
  ON CONFLICT(token) DO UPDATE SET fee_recipient=COALESCE(excluded.fee_recipient, fee_recipient), creator_tax_bps=COALESCE(excluded.creator_tax_bps, creator_tax_bps),
    name=COALESCE(excluded.name, name), symbol=COALESCE(excluded.symbol, symbol), image=COALESCE(excluded.image, image)`;
const launchArgs = (e: LaunchEvent, m?: LaunchMeta) => [
  lc(e.token), lc(e.curve), lc(e.deployer), m?.feeRecipient ? lc(m.feeRecipient) : null, lc(e.pairToken), lc(e.factory), m?.creatorTaxBps ?? null,
  lc(e.txHash), Number(e.blockNumber), e.logIndex, m?.name?.slice(0, 200) ?? null, m?.symbol?.slice(0, 50) ?? null, m?.image?.slice(0, 500) ?? null,
];

export async function upsertChainLaunch(e: LaunchEvent, meta?: LaunchMeta) {
  await exec(UPSERT_LAUNCH, launchArgs(e, meta));
}

/** Batched upsert (one round-trip per 500 rows) for fast backfills against remote libsql/Turso. */
export async function upsertChainLaunches(items: Array<{ e: LaunchEvent; meta?: LaunchMeta }>) {
  if (items.length === 0) return;
  await migrate();
  for (let i = 0; i < items.length; i += 500) {
    await db().batch(items.slice(i, i + 500).map(({ e, meta }) => ({ sql: UPSERT_LAUNCH, args: launchArgs(e, meta) })), "write");
  }
}

/** Apply CreatorFeeRecipientUpdated events (and metadata reads) in one batch. */
export async function setLaunchDetails(rows: Array<{ token: Address; feeRecipient?: Address | null; creatorTaxBps?: number | null; name?: string | null; symbol?: string | null; image?: string | null }>) {
  if (rows.length === 0) return;
  await migrate();
  const sql = `UPDATE chain_launches SET fee_recipient=COALESCE(?, fee_recipient), creator_tax_bps=COALESCE(?, creator_tax_bps), name=COALESCE(?, name), symbol=COALESCE(?, symbol), image=COALESCE(?, image) WHERE token=?`;
  for (let i = 0; i < rows.length; i += 500) {
    await db().batch(
      rows.slice(i, i + 500).map((r) => ({
        sql,
        args: [r.feeRecipient ? lc(r.feeRecipient) : null, r.creatorTaxBps ?? null, r.name?.slice(0, 200) ?? null, r.symbol?.slice(0, 50) ?? null, r.image?.slice(0, 500) ?? null, lc(r.token)],
      })),
      "write",
    );
  }
}

/** Launches whose fee recipient has not been read from the factory yet. */
export async function launchesMissingRecipient(limit: number, shard?: { k: number; n: number }): Promise<Array<{ token: string; factory: string }>> {
  if (shard && shard.n > 1) {
    return q<{ token: string; factory: string }>(`SELECT token, factory FROM chain_launches WHERE fee_recipient IS NULL AND block_number % ? = ? LIMIT ?`, [shard.n, shard.k, limit]);
  }
  return q<{ token: string; factory: string }>(`SELECT token, factory FROM chain_launches WHERE fee_recipient IS NULL LIMIT ?`, [limit]);
}

export async function countLaunchesMissingRecipient(): Promise<number> {
  return Number((await q<{ n: number }>(`SELECT COUNT(*) AS n FROM chain_launches WHERE fee_recipient IS NULL`))[0]?.n ?? 0);
}

/** Approximate launch count (MAX(rowid) is O(1); COUNT(*) would read every row, which Turso bills). */
export async function chainLaunchCount(): Promise<number> {
  return Number((await q<{ n: number }>(`SELECT COALESCE(MAX(rowid), 0) AS n FROM chain_launches`))[0]?.n ?? 0);
}

export async function chainByRecipient(addr: Address): Promise<ChainLaunchRow[]> {
  return q<ChainLaunchRow>(`SELECT * FROM chain_launches WHERE fee_recipient = ? ORDER BY block_number`, [lc(addr)]);
}

export async function chainByToken(token: Address): Promise<ChainLaunchRow | null> {
  return (await q<ChainLaunchRow>(`SELECT * FROM chain_launches WHERE token = ?`, [lc(token)]))[0] ?? null;
}

/** Same-name / same-avatar Pons tokens (warning only, never blocking). */
export async function findImitations(p: { username: string; avatarUrl: string | null; excludeTokens?: string[] }): Promise<ChainLaunchRow[]> {
  // Three separate index lookups (an OR across columns would scan the whole table: ~750k rows).
  const name = lc(p.username);
  const [byName, bySymbol, byImage] = await Promise.all([
    q<ChainLaunchRow>(`SELECT * FROM chain_launches WHERE lower(name) = ? LIMIT 20`, [name]),
    q<ChainLaunchRow>(`SELECT * FROM chain_launches WHERE lower(symbol) = ? LIMIT 20`, [name]),
    p.avatarUrl ? q<ChainLaunchRow>(`SELECT * FROM chain_launches WHERE image = ? AND image IS NOT NULL AND image <> '' LIMIT 20`, [p.avatarUrl]) : Promise.resolve([] as ChainLaunchRow[]),
  ]);
  const ex = new Set((p.excludeTokens ?? []).map(lc));
  const seen = new Set<string>();
  return [...byName, ...bySymbol, ...byImage].filter((r) => !ex.has(r.token) && !seen.has(r.token) && !!seen.add(r.token)).slice(0, 20);
}

// ---------- Ownd launches ----------
export async function insertPreparedLaunch(r: {
  platform: Platform; profileId: string; username: string; avatarUrl: string | null; recipient: Address;
  sources: VerificationSource[]; tierPct: number; name: string; symbol: string; network: string; launcher?: Address | null;
}): Promise<number> {
  await exec(
    `INSERT INTO launches (platform, profile_id, username, avatar_url, recipient, verification, tier_pct, name, symbol, status, launcher, network, created_at)
     VALUES (?,?,?,?,?,?,?,?,?, 'prepared', ?, ?, ?)`,
    [r.platform, r.profileId, r.username, r.avatarUrl, lc(r.recipient), JSON.stringify(r.sources), r.tierPct, r.name, r.symbol, r.launcher ? lc(r.launcher) : null, r.network, new Date().toISOString()],
  );
  const row = await q<{ id: number }>(`SELECT last_insert_rowid() AS id`);
  return Number(row[0].id);
}

/** Mark a prepared launch as submitted. Fails (unique index) if the profile already has a live token. */
export async function markSubmitted(id: number, txHash: Hex, launcher: Address): Promise<void> {
  await exec(`UPDATE launches SET status='pending', tx_hash=?, launcher=? WHERE id=? AND status='prepared'`, [lc(txHash), lc(launcher), id]);
}

export async function launchById(id: number): Promise<LaunchRow | null> {
  return (await q<LaunchRow>(`SELECT * FROM launches WHERE id = ?`, [id]))[0] ?? null;
}

export async function pendingLaunches(): Promise<LaunchRow[]> {
  return q<LaunchRow>(`SELECT * FROM launches WHERE status='pending'`);
}

export async function confirmLaunch(id: number, e: LaunchEvent, poolId: Hex, status: "confirmed" | "mismatch", error?: string) {
  await exec(
    `UPDATE launches SET status=?, token=?, curve=?, pool_id=?, launcher=COALESCE(launcher, ?), confirmed_at=?, error=? WHERE id=?`,
    [status, lc(e.token), lc(e.curve), lc(poolId), lc(e.deployer), new Date().toISOString(), error ?? null, id],
  );
}

export async function failLaunch(id: number, error: string) {
  await exec(`UPDATE launches SET status='failed', error=? WHERE id=?`, [error.slice(0, 500), id]);
}

export async function liveLaunchForProfile(platform: Platform, profileId: string): Promise<LaunchRow | null> {
  return (await q<LaunchRow>(`SELECT * FROM launches WHERE platform=? AND profile_id=? AND status IN ('pending','confirmed','mismatch') LIMIT 1`, [platform, profileId]))[0] ?? null;
}

export async function launchByToken(token: Address): Promise<LaunchRow | null> {
  return (await q<LaunchRow>(`SELECT * FROM launches WHERE token = ? LIMIT 1`, [lc(token)]))[0] ?? null;
}

export async function listOwndTokens(opts: { includeHidden?: boolean } = {}): Promise<(LaunchRow & { hidden: number })[]> {
  const rows = await q<LaunchRow & { hidden: number }>(
    `SELECT l.*, CASE WHEN o.profile_id IS NULL THEN 0 ELSE 1 END AS hidden
     FROM launches l LEFT JOIN opt_outs o ON o.platform=l.platform AND o.profile_id=l.profile_id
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
    for (const r of await chainByRecipient(p.evmAddress)) {
      if (!existing.some((e) => e.token.toLowerCase() === r.token)) existing.push({ token: r.token as Address, source: "onchain" });
    }
  }
  // Same-name tokens are a warning only (owner decision 2026-12-04): rule 2 blocks on Ownd launches
  // and on tokens that actually route creator fees to the profile's address.
  const similar = (await findImitations({ username: p.username, avatarUrl: p.avatarUrl, excludeTokens: existing.map((e) => e.token) }))
    .map((r) => ({ token: r.token as Address, name: r.name, symbol: r.symbol }));
  return { existing, optedOut: await isOptedOut(p.platform, p.profileId), similar };
}

// ---------- trades & fee sweeps (Ownd tokens) ----------
export interface TradeRow { tx_hash: string; log_index: number; token: string; venue: "curve" | "pool"; side: "buy" | "sell"; eth_amount: string; token_amount: string; price: number; block_number: number; ts: number | null }

export async function insertTrades(rows: Array<{ txHash: Hex; logIndex: number; token: Address; venue: "curve" | "pool"; side: "buy" | "sell"; eth: bigint; tokens: bigint; price: number; blockNumber: bigint; ts: number | null }>) {
  if (rows.length === 0) return;
  await migrate();
  const sql = `INSERT OR IGNORE INTO trades (tx_hash, log_index, token, venue, side, eth_amount, token_amount, price, block_number, ts) VALUES (?,?,?,?,?,?,?,?,?,?)`;
  for (let i = 0; i < rows.length; i += 500) {
    await db().batch(rows.slice(i, i + 500).map((r) => ({ sql, args: [lc(r.txHash), r.logIndex, lc(r.token), r.venue, r.side, r.eth.toString(), r.tokens.toString(), r.price, Number(r.blockNumber), r.ts] })), "write");
  }
}

export async function tradesForToken(token: Address, limit = 2000): Promise<TradeRow[]> {
  return q<TradeRow>(`SELECT * FROM trades WHERE token = ? ORDER BY block_number ASC, log_index ASC LIMIT ?`, [lc(token), limit]);
}

export async function tradeStats(token: Address): Promise<{ trades: number; volumeWei: bigint }> {
  const rows = await q<{ eth_amount: string }>(`SELECT eth_amount FROM trades WHERE token = ?`, [lc(token)]);
  return { trades: rows.length, volumeWei: rows.reduce((s, r) => s + BigInt(r.eth_amount), 0n) };
}

export async function insertFeeSweeps(rows: Array<{ txHash: Hex; logIndex: number; token: Address; creatorAmount: bigint; blockNumber: bigint }>) {
  if (rows.length === 0) return;
  await migrate();
  const sql = `INSERT OR IGNORE INTO fee_sweeps (tx_hash, log_index, token, creator_amount, block_number) VALUES (?,?,?,?,?)`;
  await db().batch(rows.map((r) => ({ sql, args: [lc(r.txHash), r.logIndex, lc(r.token), r.creatorAmount.toString(), Number(r.blockNumber)] })), "write");
}

export async function totalSwept(token: Address): Promise<bigint> {
  const rows = await q<{ creator_amount: string }>(`SELECT creator_amount FROM fee_sweeps WHERE token = ?`, [lc(token)]);
  return rows.reduce((s, r) => s + BigInt(r.creator_amount), 0n);
}

/** Ownd tokens the indexer follows for trades and sweeps. */
export async function trackedTokens(): Promise<Array<{ token: string; curve: string; pool_id: string | null; confirmed_block: number | null }>> {
  return q(`SELECT l.token AS token, l.curve AS curve, l.pool_id AS pool_id, c.block_number AS confirmed_block
            FROM launches l LEFT JOIN chain_launches c ON c.token = l.token
            WHERE l.status IN ('confirmed','mismatch') AND l.token IS NOT NULL AND l.curve IS NOT NULL`);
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

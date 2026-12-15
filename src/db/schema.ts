/**
 * Ownd schema (SQLite / libsql). Embedded so serverless bundles always include it.
 *
 * Pons v2 on Robinhood Chain uses its own tables (chain_launches, launches, trades, fee_sweeps).
 * The tables from the earlier Montra/Elysium version (onchain_launches, ownd_launches, swaps,
 * fee_claims) are left untouched as a read-only archive; profiles, opt-outs and Fomo
 * registrations are shared.
 */
export const SCHEMA_SQL = `
-- Every Pons v2 launch seen on-chain (not only Ownd's). Used for duplicate detection (rule 2).
CREATE TABLE IF NOT EXISTS chain_launches (
  token           TEXT PRIMARY KEY,           -- lowercase address
  curve           TEXT NOT NULL,
  deployer        TEXT NOT NULL,
  fee_recipient   TEXT,                       -- current creatorFeeRecipient (NULL until read)
  pair_token      TEXT NOT NULL,
  factory         TEXT NOT NULL,
  creator_tax_bps INTEGER,
  tx_hash         TEXT NOT NULL,
  block_number    INTEGER NOT NULL,
  log_index       INTEGER NOT NULL,
  name            TEXT,
  symbol          TEXT,
  image           TEXT
);
CREATE INDEX IF NOT EXISTS idx_cl_recipient ON chain_launches(fee_recipient);
-- Redundant with idx_cl_recipient (which also serves "fee_recipient IS NULL"); dropped to save writes.
DROP INDEX IF EXISTS idx_cl_pending;
CREATE INDEX IF NOT EXISTS idx_cl_image ON chain_launches(image) WHERE image IS NOT NULL AND image <> '';
CREATE INDEX IF NOT EXISTS idx_cl_name ON chain_launches(lower(name));
CREATE INDEX IF NOT EXISTS idx_cl_symbol ON chain_launches(lower(symbol));

-- Launches made through Ownd: profile <-> token <-> recipient.
CREATE TABLE IF NOT EXISTS launches (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  platform       TEXT NOT NULL,
  profile_id     TEXT NOT NULL,
  username       TEXT NOT NULL,
  avatar_url     TEXT,
  recipient      TEXT NOT NULL,               -- verified EVM address (lowercase)
  verification   TEXT NOT NULL,               -- JSON sources at launch time
  tier_pct       INTEGER NOT NULL,            -- creator tax %
  name           TEXT NOT NULL,
  symbol         TEXT NOT NULL,
  tx_hash        TEXT UNIQUE,
  status         TEXT NOT NULL,               -- prepared | pending | confirmed | failed | mismatch
  token          TEXT,
  curve          TEXT,
  pool_id        TEXT,
  launcher       TEXT,
  network        TEXT NOT NULL,
  created_at     TEXT NOT NULL,
  confirmed_at   TEXT,
  error          TEXT
);
-- One profile = one live token (rule 2). prepared/failed rows don't count.
CREATE UNIQUE INDEX IF NOT EXISTS uq_launches_profile_live
  ON launches(platform, profile_id) WHERE status IN ('pending', 'confirmed', 'mismatch');
CREATE INDEX IF NOT EXISTS idx_launches_token ON launches(token);

-- Trades on Ownd tokens (bonding curve + graduated Uniswap v4 pool), for the price chart.
CREATE TABLE IF NOT EXISTS trades (
  tx_hash        TEXT NOT NULL,
  log_index      INTEGER NOT NULL,
  token          TEXT NOT NULL,
  venue          TEXT NOT NULL,               -- curve | pool
  side           TEXT NOT NULL,               -- buy | sell
  eth_amount     TEXT NOT NULL,
  token_amount   TEXT NOT NULL,
  price          REAL NOT NULL,               -- ETH per token
  block_number   INTEGER NOT NULL,
  ts             INTEGER,
  PRIMARY KEY (tx_hash, log_index)
);
CREATE INDEX IF NOT EXISTS idx_trades_token ON trades(token, block_number);

-- Creator-fee sweeps (curve FeesSwept / hook PoolFeesSwept) for Ownd tokens: what reached the escrow.
CREATE TABLE IF NOT EXISTS fee_sweeps (
  tx_hash        TEXT NOT NULL,
  log_index      INTEGER NOT NULL,
  token          TEXT NOT NULL,
  creator_amount TEXT NOT NULL,
  block_number   INTEGER NOT NULL,
  PRIMARY KEY (tx_hash, log_index)
);
CREATE INDEX IF NOT EXISTS idx_sweeps_token ON fee_sweeps(token);

-- Cached resolver results (display only; tokenization always re-resolves fresh).
CREATE TABLE IF NOT EXISTS profiles (
  platform       TEXT NOT NULL,
  profile_id     TEXT NOT NULL,
  username       TEXT NOT NULL,
  avatar_url     TEXT,
  followers      INTEGER,
  x_username     TEXT,
  primary_wallet TEXT,
  reported_evm   TEXT,
  rank           INTEGER,
  updated_at     TEXT NOT NULL,
  PRIMARY KEY (platform, profile_id)
);

-- Opt-outs: hide tokens from Ownd UI and block future tokenization.
CREATE TABLE IF NOT EXISTS opt_outs (
  platform       TEXT NOT NULL,
  profile_id     TEXT NOT NULL,
  address        TEXT NOT NULL,
  message        TEXT NOT NULL,
  signature      TEXT NOT NULL,
  created_at     TEXT NOT NULL,
  PRIMARY KEY (platform, profile_id)
);

-- Fomo profiles registered by their owners (signature from the Fomo account's EVM wallet).
CREATE TABLE IF NOT EXISTS fomo_registrations (
  handle         TEXT PRIMARY KEY,            -- lowercase, no @
  address        TEXT NOT NULL UNIQUE,        -- lowercase EVM address
  message        TEXT NOT NULL,
  signature      TEXT NOT NULL,
  created_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS indexer_state (
  key            TEXT PRIMARY KEY,
  value          TEXT NOT NULL
);
`;

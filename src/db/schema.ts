/** Ownd schema (SQLite / libsql). Embedded so serverless bundles always include it. */
export const SCHEMA_SQL = `-- Ownd schema (SQLite / libsql). Portable to Postgres with minor type changes.

-- Every Montra launch seen on-chain (not only Ownd's). Used for duplicate detection (rule 2).
CREATE TABLE IF NOT EXISTS onchain_launches (
  token          TEXT PRIMARY KEY,           -- lowercase address
  pool_id        TEXT NOT NULL,
  creator        TEXT NOT NULL,
  fee_recipient  TEXT NOT NULL,
  config_id      TEXT NOT NULL,
  quote_token    TEXT NOT NULL,
  initial_buy    TEXT NOT NULL,
  tx_hash        TEXT NOT NULL,
  block_number   INTEGER NOT NULL,
  log_index      INTEGER NOT NULL,
  name           TEXT,
  symbol         TEXT,
  image          TEXT,
  description    TEXT
);
CREATE INDEX IF NOT EXISTS idx_onchain_recipient ON onchain_launches(fee_recipient);
CREATE INDEX IF NOT EXISTS idx_onchain_name ON onchain_launches(lower(name));
CREATE INDEX IF NOT EXISTS idx_onchain_symbol ON onchain_launches(lower(symbol));

-- Launches made through Ownd: profile <-> token <-> recipient.
CREATE TABLE IF NOT EXISTS ownd_launches (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  platform       TEXT NOT NULL,
  profile_id     TEXT NOT NULL,
  username       TEXT NOT NULL,
  avatar_url     TEXT,
  recipient      TEXT NOT NULL,               -- verified EVM address (lowercase)
  verification   TEXT NOT NULL,               -- JSON sources at launch time
  tier_pct       INTEGER NOT NULL,
  name           TEXT NOT NULL,
  symbol         TEXT NOT NULL,
  tx_hash        TEXT UNIQUE,
  status         TEXT NOT NULL,               -- prepared | pending | confirmed | failed | mismatch
  token          TEXT,
  pool_id        TEXT,
  creator        TEXT,
  network        TEXT NOT NULL,
  created_at     TEXT NOT NULL,
  confirmed_at   TEXT,
  error          TEXT
);
-- One profile = one live token (rule 2). prepared/failed rows don't count.
CREATE UNIQUE INDEX IF NOT EXISTS uq_ownd_profile_live
  ON ownd_launches(platform, profile_id) WHERE status IN ('pending', 'confirmed', 'mismatch');
CREATE INDEX IF NOT EXISTS idx_ownd_token ON ownd_launches(token);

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

-- Creator-fee claims (hook Claimed event) for Ownd tokens.
CREATE TABLE IF NOT EXISTS fee_claims (
  tx_hash        TEXT NOT NULL,
  log_index      INTEGER NOT NULL,
  pool_id        TEXT NOT NULL,
  recipient      TEXT NOT NULL,
  amount         TEXT NOT NULL,
  block_number   INTEGER NOT NULL,
  PRIMARY KEY (tx_hash, log_index)
);
CREATE INDEX IF NOT EXISTS idx_claims_pool ON fee_claims(pool_id);

-- Swaps on Ownd pools (for price chart).
CREATE TABLE IF NOT EXISTS swaps (
  tx_hash        TEXT NOT NULL,
  log_index      INTEGER NOT NULL,
  pool_id        TEXT NOT NULL,
  amount0        TEXT NOT NULL,
  amount1        TEXT NOT NULL,
  sqrt_price_x96 TEXT NOT NULL,
  block_number   INTEGER NOT NULL,
  ts             INTEGER,
  PRIMARY KEY (tx_hash, log_index)
);
CREATE INDEX IF NOT EXISTS idx_swaps_pool ON swaps(pool_id, block_number);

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

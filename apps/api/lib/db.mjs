import { AsyncLocalStorage } from "node:async_hooks";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { now, secret } from "./common.mjs";

const DEFAULT_SQLITE_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "data",
  "vpay.sqlite",
);

// Parse PostgreSQL int8 (OID 20) as JS Number when within safe integer bounds
// so COUNT(*) and Unix second timestamps match SQLite numeric types.
pg.types.setTypeParser(20, (val) => {
  const n = Number(val);
  return Number.isSafeInteger(n) ? n : val;
});

const txStore = new AsyncLocalStorage();

let sqliteDatabase = null;
let sqlitePath = null;
let sqliteTxQueue = Promise.resolve();

let pgPool = null;
let pgUrl = null;
let pgInitPromise = null;

const DEFAULT_POLICY = JSON.stringify({
  inspection: 259200,
  ship_window: 259200,
  return_window: 604800,
  reserve: 900,
  invite: 604800,
  review: 172800,
});

const ACCOUNT_SCHEMA = `
  CREATE TABLE IF NOT EXISTS accounts(
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    address TEXT UNIQUE REFERENCES users(address)
  );
  CREATE TABLE IF NOT EXISTS account_wallets(
    address TEXT PRIMARY KEY REFERENCES users(address),
    account_id TEXT NOT NULL REFERENCES accounts(id)
  );
  CREATE INDEX IF NOT EXISTS account_wallets_by_account ON account_wallets(account_id);
  CREATE TABLE IF NOT EXISTS password_attempts(
    identifier TEXT PRIMARY KEY,
    attempts INTEGER NOT NULL,
    expires BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS password_attempts_expiry ON password_attempts(expires);
  CREATE TABLE IF NOT EXISTS account_mail(
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id),
    purpose TEXT NOT NULL,
    expires BIGINT NOT NULL,
    next_attempt BIGINT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    sent_at BIGINT
  );
  CREATE INDEX IF NOT EXISTS account_mail_due ON account_mail(next_attempt);
  CREATE INDEX IF NOT EXISTS account_mail_owner ON account_mail(account_id, purpose);
  CREATE TABLE IF NOT EXISTS transaction_mail(
    id TEXT PRIMARY KEY,
    event_id BIGINT NOT NULL,
    account_id TEXT NOT NULL REFERENCES accounts(id),
    deal TEXT NOT NULL,
    category TEXT NOT NULL,
    kind TEXT NOT NULL,
    phase TEXT,
    deadline BIGINT,
    expires BIGINT NOT NULL,
    next_attempt BIGINT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    sent_at BIGINT,
    UNIQUE(event_id, account_id)
  );
  CREATE INDEX IF NOT EXISTS transaction_mail_due ON transaction_mail(next_attempt);
  CREATE TABLE IF NOT EXISTS identity_checks(
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id),
    attempt INTEGER NOT NULL,
    status TEXT NOT NULL,
    created BIGINT NOT NULL,
    updated BIGINT NOT NULL,
    UNIQUE(account_id, attempt)
  );
  CREATE INDEX IF NOT EXISTS identity_checks_updated ON identity_checks(updated);
`;

const INVITE_VIEWS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS invite_views(
    deal TEXT PRIMARY KEY REFERENCES deals(id),
    opened BIGINT NOT NULL
  );
`;

const NOTIFICATIONS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS notifications(
    id TEXT PRIMARY KEY,
    recipient_key TEXT NOT NULL,
    account_id TEXT,
    wallet_address TEXT,
    deal TEXT,
    event_id BIGINT,
    category TEXT NOT NULL,
    kind TEXT NOT NULL,
    priority TEXT NOT NULL DEFAULT 'NORMAL',
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    href TEXT NOT NULL,
    metadata TEXT NOT NULL DEFAULT '{}',
    read_at BIGINT,
    archived_at BIGINT,
    created_at BIGINT NOT NULL,
    UNIQUE(event_id, recipient_key)
  );
  CREATE INDEX IF NOT EXISTS notifications_inbox ON notifications(recipient_key, archived_at, read_at, created_at DESC);
  CREATE INDEX IF NOT EXISTS notifications_category ON notifications(recipient_key, category, created_at DESC);
`;

const SUPPORT_SCHEMA = `
  CREATE TABLE IF NOT EXISTS support_requests(
    id TEXT PRIMARY KEY,
    requester TEXT NOT NULL,
    deal TEXT REFERENCES deals(id),
    category TEXT NOT NULL,
    subject TEXT NOT NULL,
    description TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'OPEN',
    assigned TEXT REFERENCES users(address),
    created BIGINT NOT NULL,
    updated BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS support_by_requester ON support_requests(requester, updated);
  CREATE TABLE IF NOT EXISTS support_updates(
    id TEXT PRIMARY KEY,
    request TEXT NOT NULL REFERENCES support_requests(id),
    status TEXT NOT NULL,
    message TEXT NOT NULL,
    at BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS support_updates_by_request ON support_updates(request, at);
`;

const SETTLEMENT_PROPOSAL_SCHEMA = `
  CREATE TABLE IF NOT EXISTS settlement_proposals(
    id TEXT PRIMARY KEY,
    deal TEXT NOT NULL REFERENCES deals(id),
    revision INTEGER NOT NULL,
    proposer TEXT NOT NULL,
    buyer_share TEXT NOT NULL,
    needs_return INTEGER NOT NULL,
    rationale TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'PENDING',
    created BIGINT NOT NULL,
    expires BIGINT NOT NULL,
    responded BIGINT
  );
  CREATE INDEX IF NOT EXISTS settlement_proposal_history ON settlement_proposals(deal, created);
  CREATE UNIQUE INDEX IF NOT EXISTS settlement_proposal_active ON settlement_proposals(deal, revision)
    WHERE state IN ('PENDING','ACCEPTED');
`;

const CARRIER_BOOKING_SCHEMA = `
  CREATE TABLE IF NOT EXISTS carrier_booking_offers(
    id TEXT PRIMARY KEY,
    deal TEXT NOT NULL REFERENCES deals(id),
    reference TEXT NOT NULL,
    carrier TEXT NOT NULL,
    service TEXT NOT NULL,
    price_vnd TEXT NOT NULL,
    expires BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS carrier_offer_expiry ON carrier_booking_offers(expires);
  CREATE TABLE IF NOT EXISTS carrier_booking_requests(
    id TEXT PRIMARY KEY,
    deal TEXT NOT NULL REFERENCES deals(id),
    offer TEXT NOT NULL UNIQUE REFERENCES carrier_booking_offers(id),
    binding TEXT NOT NULL UNIQUE,
    state TEXT NOT NULL,
    tracking TEXT,
    updated BIGINT NOT NULL,
    next_attempt BIGINT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS carrier_booking_due ON carrier_booking_requests(state,next_attempt);
  CREATE UNIQUE INDEX IF NOT EXISTS carrier_booking_active ON carrier_booking_requests(deal)
    WHERE state IN ('PENDING','BOOKED','NEEDS_REVIEW');
`;

const jurySchema = (intType) => `
  CREATE TABLE IF NOT EXISTS juror_profiles(
    account_id TEXT PRIMARY KEY REFERENCES accounts(id),
    wallet_address TEXT REFERENCES users(address),
    is_ready INTEGER NOT NULL DEFAULT 0,
    available_stake_minor TEXT NOT NULL DEFAULT '0',
    locked_stake_minor TEXT NOT NULL DEFAULT '0',
    total_earned_minor TEXT NOT NULL DEFAULT '0',
    total_slashed_minor TEXT NOT NULL DEFAULT '0',
    reputation_score INTEGER NOT NULL DEFAULT 100,
    cases_voted INTEGER NOT NULL DEFAULT 0,
    cases_majority INTEGER NOT NULL DEFAULT 0,
    cases_missed INTEGER NOT NULL DEFAULT 0,
    updated_at ${intType} NOT NULL
  );
  CREATE TABLE IF NOT EXISTS juror_stake_ledger(
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id),
    case_id TEXT,
    kind TEXT NOT NULL,
    amount_minor TEXT NOT NULL,
    request_id TEXT,
    created_at ${intType} NOT NULL,
    UNIQUE(account_id, request_id)
  );
  CREATE INDEX IF NOT EXISTS juror_stake_ledger_acct ON juror_stake_ledger(account_id, created_at DESC);
  CREATE TABLE IF NOT EXISTS jury_cases(
    id TEXT PRIMARY KEY,
    deal_id TEXT NOT NULL REFERENCES deals(id),
    deal_revision INTEGER NOT NULL DEFAULT 0,
    initiator_account_id TEXT REFERENCES accounts(id),
    initiator_side TEXT NOT NULL,
    status TEXT NOT NULL,
    required_jurors INTEGER NOT NULL DEFAULT 9,
    fixed_stake_minor TEXT NOT NULL DEFAULT '20000000',
    arbitration_fee_minor TEXT NOT NULL DEFAULT '45000000',
    slashed_pool_minor TEXT NOT NULL DEFAULT '0',
    selection_round INTEGER NOT NULL DEFAULT 1,
    reassign_count INTEGER NOT NULL DEFAULT 0,
    invite_deadline ${intType} NOT NULL,
    voting_deadline ${intType} NOT NULL,
    winner_side TEXT,
    buyer_votes INTEGER,
    seller_votes INTEGER,
    settlement_action TEXT,
    settlement_status TEXT,
    settlement_payload TEXT,
    created_at ${intType} NOT NULL,
    resolved_at ${intType},
    UNIQUE(deal_id, deal_revision)
  );
  CREATE INDEX IF NOT EXISTS jury_cases_status ON jury_cases(status, invite_deadline, voting_deadline);
  CREATE TABLE IF NOT EXISTS jury_assignments(
    id TEXT PRIMARY KEY,
    case_id TEXT NOT NULL REFERENCES jury_cases(id),
    juror_account_id TEXT NOT NULL REFERENCES accounts(id),
    slot_index INTEGER NOT NULL,
    round INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL,
    stake_locked_minor TEXT NOT NULL DEFAULT '0',
    stake_status TEXT NOT NULL DEFAULT 'NONE',
    reward_minor TEXT NOT NULL DEFAULT '0',
    reputation_delta INTEGER NOT NULL DEFAULT 0,
    invited_at ${intType} NOT NULL,
    invite_expires_at ${intType} NOT NULL,
    responded_at ${intType},
    access_revoked_at ${intType},
    UNIQUE(case_id, juror_account_id)
  );
  CREATE INDEX IF NOT EXISTS jury_assignments_juror ON jury_assignments(juror_account_id, status);
  CREATE INDEX IF NOT EXISTS jury_assignments_case ON jury_assignments(case_id, status);
  CREATE TABLE IF NOT EXISTS jury_votes_commit(
    case_id TEXT NOT NULL REFERENCES jury_cases(id),
    juror_account_id TEXT NOT NULL REFERENCES accounts(id),
    commitment_hash TEXT NOT NULL,
    sealed_envelope TEXT,
    revealed_choice TEXT,
    committed_at ${intType} NOT NULL,
    revealed_at ${intType},
    wallet_address TEXT,
    stake_minor TEXT NOT NULL DEFAULT '0',
    stake_tx_hash TEXT,
    claim_tx_hash TEXT,
    claimed_at ${intType},
    PRIMARY KEY(case_id, juror_account_id)
  );
  CREATE TABLE IF NOT EXISTS jury_intents(
    hash TEXT PRIMARY KEY,
    case_id TEXT NOT NULL REFERENCES jury_cases(id),
    account_id TEXT NOT NULL REFERENCES accounts(id),
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    xdr TEXT NOT NULL,
    signed TEXT,
    status TEXT NOT NULL,
    expires ${intType} NOT NULL,
    created ${intType} NOT NULL,
    payload TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS jury_intent_case ON jury_intents(case_id, account_id, action, status);
  CREATE TABLE IF NOT EXISTS jury_feed_posts(
    id TEXT PRIMARY KEY,
    case_id TEXT NOT NULL UNIQUE REFERENCES jury_cases(id),
    category TEXT NOT NULL,
    redacted_title TEXT NOT NULL,
    redacted_summary TEXT NOT NULL,
    amount_band TEXT NOT NULL,
    buyer_alias TEXT NOT NULL,
    seller_alias TEXT NOT NULL,
    redaction_meta TEXT NOT NULL DEFAULT '{}',
    visibility TEXT NOT NULL DEFAULT 'COMMUNITY',
    bookmark_count INTEGER NOT NULL DEFAULT 0,
    helpful_count INTEGER NOT NULL DEFAULT 0,
    created_at ${intType} NOT NULL
  );
  CREATE TABLE IF NOT EXISTS jury_feed_engagement(
    post_id TEXT NOT NULL REFERENCES jury_feed_posts(id),
    account_id TEXT NOT NULL REFERENCES accounts(id),
    kind TEXT NOT NULL,
    created_at ${intType} NOT NULL,
    PRIMARY KEY(post_id, account_id, kind)
  );
  CREATE TABLE IF NOT EXISTS jury_evidence_redactions(
    evidence_id TEXT PRIMARY KEY REFERENCES evidence(id),
    case_id TEXT NOT NULL REFERENCES jury_cases(id),
    redaction_meta TEXT NOT NULL,
    created_at ${intType} NOT NULL
  );
`;

const JURY_PG_SCHEMA = jurySchema("BIGINT");
const JURY_SQLITE_SCHEMA = jurySchema("INTEGER");

const PG_SCHEMA = `
  CREATE TABLE IF NOT EXISTS users(
    address TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    disabled INTEGER NOT NULL DEFAULT 0,
    resolver INTEGER NOT NULL DEFAULT 0,
    joined BIGINT NOT NULL
  );
  ${ACCOUNT_SCHEMA}
  CREATE TABLE IF NOT EXISTS challenges(
    id TEXT PRIMARY KEY,
    address TEXT NOT NULL,
    message TEXT NOT NULL,
    expires BIGINT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions(
    hash TEXT PRIMARY KEY,
    address TEXT REFERENCES users(address),
    created BIGINT NOT NULL,
    expires BIGINT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS deals(
    id TEXT PRIMARY KEY,
    seller TEXT NOT NULL REFERENCES users(address),
    buyer TEXT REFERENCES users(address),
    invite TEXT UNIQUE,
    invite_until BIGINT NOT NULL,
    reserved_until BIGINT,
    version INTEGER NOT NULL DEFAULT 1,
    phase TEXT NOT NULL DEFAULT 'AwaitingBuyer',
    revision INTEGER NOT NULL DEFAULT 0,
    deadline BIGINT NOT NULL DEFAULT 0,
    assigned TEXT,
    buyer_share TEXT NOT NULL DEFAULT '0',
    chain_since BIGINT,
    checked BIGINT NOT NULL DEFAULT 0,
    next_check BIGINT NOT NULL DEFAULT 0,
    contract TEXT,
    escrow_asset TEXT NOT NULL DEFAULT 'XLM',
    escrow_issuer TEXT,
    token_contract TEXT,
    pricing_mode TEXT NOT NULL DEFAULT 'ASSET_FIXED',
    display_currency TEXT NOT NULL DEFAULT 'VND',
    amount_minor TEXT,
    quoted_vnd TEXT,
    quote_id TEXT,
    funded_amount_minor TEXT,
    created BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS deal_buyer ON deals(buyer);
  CREATE INDEX IF NOT EXISTS deal_seller ON deals(seller);
  CREATE INDEX IF NOT EXISTS deal_due ON deals(next_check);
  ${INVITE_VIEWS_SCHEMA}
  ${NOTIFICATIONS_SCHEMA}
  ${SUPPORT_SCHEMA}
  ${SETTLEMENT_PROPOSAL_SCHEMA}
  ${CARRIER_BOOKING_SCHEMA}
  CREATE TABLE IF NOT EXISTS terms(
    deal TEXT REFERENCES deals(id),
    version INTEGER,
    hash TEXT NOT NULL,
    body TEXT NOT NULL,
    PRIMARY KEY(deal, version)
  );
  CREATE TABLE IF NOT EXISTS quotes(
    id TEXT PRIMARY KEY,
    deal TEXT NOT NULL REFERENCES deals(id),
    terms_version INTEGER NOT NULL,
    terms_hash TEXT NOT NULL,
    binding_hash TEXT NOT NULL,
    price_vnd TEXT NOT NULL,
    fx_rate_num TEXT NOT NULL,
    fx_rate_den TEXT NOT NULL,
    spread_bps INTEGER NOT NULL,
    raw_usdc_minor TEXT NOT NULL,
    rounded_usdc_minor TEXT NOT NULL,
    rounding_mode TEXT NOT NULL DEFAULT 'CEIL',
    sources_json TEXT NOT NULL,
    fetched_at BIGINT NOT NULL,
    expires_at BIGINT NOT NULL,
    status TEXT NOT NULL DEFAULT 'Active',
    hmac TEXT NOT NULL,
    created BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS quote_deal ON quotes(deal, created);
  CREATE TABLE IF NOT EXISTS acceptances(
    id BIGSERIAL PRIMARY KEY,
    deal TEXT REFERENCES deals(id),
    version INTEGER,
    buyer TEXT,
    accepted BIGINT
  );
  CREATE TABLE IF NOT EXISTS events(
    id BIGSERIAL PRIMARY KEY,
    deal TEXT,
    actor TEXT NOT NULL,
    kind TEXT NOT NULL,
    body TEXT NOT NULL,
    scope TEXT NOT NULL,
    at BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS event_deal ON events(deal, id);
  CREATE TABLE IF NOT EXISTS intents(
    hash TEXT PRIMARY KEY,
    deal TEXT NOT NULL REFERENCES deals(id),
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    revision INTEGER NOT NULL,
    version INTEGER NOT NULL,
    xdr TEXT NOT NULL,
    signed TEXT,
    status TEXT NOT NULL,
    expires BIGINT NOT NULL,
    created BIGINT NOT NULL,
    payload TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS intent_deal ON intents(deal, status);
  CREATE TABLE IF NOT EXISTS chain_receipts(
    deal TEXT REFERENCES deals(id),
    revision INTEGER,
    phase TEXT,
    hash TEXT,
    ledger BIGINT,
    at BIGINT,
    PRIMARY KEY(deal, revision)
  );
  CREATE TABLE IF NOT EXISTS shipments(
    deal TEXT REFERENCES deals(id),
    leg TEXT NOT NULL,
    tracking TEXT UNIQUE NOT NULL,
    binding TEXT NOT NULL,
    status TEXT NOT NULL,
    last_at BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY(deal, leg)
  );
  CREATE TABLE IF NOT EXISTS carrier_events(
    id TEXT PRIMARY KEY,
    deal TEXT,
    leg TEXT,
    kind TEXT,
    at BIGINT,
    body_hash TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'Queued'
  );
  CREATE TABLE IF NOT EXISTS evidence(
    id TEXT PRIMARY KEY,
    deal TEXT REFERENCES deals(id),
    actor TEXT,
    name TEXT,
    type TEXT,
    hash TEXT NOT NULL,
    data BYTEA NOT NULL,
    at BIGINT
  );
  CREATE TABLE IF NOT EXISTS policy(
    version INTEGER PRIMARY KEY,
    body TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS alerts(
    deal TEXT,
    revision INTEGER,
    kind TEXT,
    owner TEXT,
    due BIGINT,
    state TEXT NOT NULL DEFAULT 'Open',
    PRIMARY KEY(deal, revision, kind)
  );
  CREATE TABLE IF NOT EXISTS replay(
    actor TEXT,
    key TEXT,
    body_hash TEXT,
    result TEXT,
    PRIMARY KEY(actor, key)
  );
  ${JURY_PG_SCHEMA}
`;

const SQLITE_SCHEMA = `
  PRAGMA busy_timeout=5000;
  PRAGMA journal_mode=WAL;
  PRAGMA foreign_keys=ON;
  CREATE TABLE IF NOT EXISTS users(address TEXT PRIMARY KEY, name TEXT NOT NULL, disabled INTEGER DEFAULT 0,
    resolver INTEGER DEFAULT 0, joined INTEGER NOT NULL);
  ${ACCOUNT_SCHEMA}
  CREATE TABLE IF NOT EXISTS challenges(id TEXT PRIMARY KEY,address TEXT NOT NULL,message TEXT NOT NULL,expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,address TEXT REFERENCES users,created INTEGER NOT NULL,expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS deals(id TEXT PRIMARY KEY,seller TEXT NOT NULL REFERENCES users,buyer TEXT REFERENCES users,
    invite TEXT UNIQUE,invite_until INTEGER NOT NULL,reserved_until INTEGER,version INTEGER NOT NULL DEFAULT 1,
    phase TEXT NOT NULL DEFAULT 'AwaitingBuyer',revision INTEGER NOT NULL DEFAULT 0,deadline INTEGER NOT NULL DEFAULT 0,
    assigned TEXT,buyer_share TEXT NOT NULL DEFAULT '0',chain_since INTEGER,checked INTEGER NOT NULL DEFAULT 0,
    next_check INTEGER NOT NULL DEFAULT 0,contract TEXT,
    escrow_asset TEXT NOT NULL DEFAULT 'XLM',escrow_issuer TEXT,token_contract TEXT,
    pricing_mode TEXT NOT NULL DEFAULT 'ASSET_FIXED',display_currency TEXT NOT NULL DEFAULT 'VND',
    amount_minor TEXT,quoted_vnd TEXT,quote_id TEXT,funded_amount_minor TEXT,
    created INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS deal_buyer ON deals(buyer);
  CREATE INDEX IF NOT EXISTS deal_seller ON deals(seller);
  CREATE INDEX IF NOT EXISTS deal_due ON deals(next_check);
  ${INVITE_VIEWS_SCHEMA}
  ${NOTIFICATIONS_SCHEMA}
  ${SUPPORT_SCHEMA}
  ${SETTLEMENT_PROPOSAL_SCHEMA}
  ${CARRIER_BOOKING_SCHEMA}
  CREATE TABLE IF NOT EXISTS terms(deal TEXT REFERENCES deals,version INTEGER,hash TEXT NOT NULL,body TEXT NOT NULL,PRIMARY KEY(deal,version));
  CREATE TABLE IF NOT EXISTS quotes(id TEXT PRIMARY KEY,deal TEXT NOT NULL REFERENCES deals(id),
    terms_version INTEGER NOT NULL,terms_hash TEXT NOT NULL,binding_hash TEXT NOT NULL,
    price_vnd TEXT NOT NULL,fx_rate_num TEXT NOT NULL,fx_rate_den TEXT NOT NULL,
    spread_bps INTEGER NOT NULL,raw_usdc_minor TEXT NOT NULL,rounded_usdc_minor TEXT NOT NULL,
    rounding_mode TEXT NOT NULL DEFAULT 'CEIL',sources_json TEXT NOT NULL,
    fetched_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'Active',
    hmac TEXT NOT NULL,created INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS quote_deal ON quotes(deal,created);
  CREATE TABLE IF NOT EXISTS acceptances(id INTEGER PRIMARY KEY,deal TEXT REFERENCES deals,version INTEGER,buyer TEXT,accepted INTEGER);
  CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,deal TEXT,actor TEXT NOT NULL,kind TEXT NOT NULL,body TEXT NOT NULL,scope TEXT NOT NULL,at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS event_deal ON events(deal,id);
  CREATE TABLE IF NOT EXISTS intents(hash TEXT PRIMARY KEY,deal TEXT NOT NULL REFERENCES deals,actor TEXT NOT NULL,
    action TEXT NOT NULL,revision INTEGER NOT NULL,version INTEGER NOT NULL,xdr TEXT NOT NULL,signed TEXT,
    status TEXT NOT NULL,expires INTEGER NOT NULL,created INTEGER NOT NULL,payload TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS intent_deal ON intents(deal,status);
  CREATE TABLE IF NOT EXISTS chain_receipts(deal TEXT REFERENCES deals,revision INTEGER,phase TEXT,hash TEXT,ledger INTEGER,at INTEGER,PRIMARY KEY(deal,revision));
  CREATE TABLE IF NOT EXISTS shipments(deal TEXT REFERENCES deals,leg TEXT NOT NULL,tracking TEXT UNIQUE NOT NULL,
    binding TEXT NOT NULL,status TEXT NOT NULL,last_at INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(deal,leg));
  CREATE TABLE IF NOT EXISTS carrier_events(id TEXT PRIMARY KEY,deal TEXT,leg TEXT,kind TEXT,at INTEGER,body_hash TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'Queued');
  CREATE TABLE IF NOT EXISTS evidence(id TEXT PRIMARY KEY,deal TEXT REFERENCES deals,actor TEXT,name TEXT,type TEXT,
    hash TEXT NOT NULL,data BLOB NOT NULL,at INTEGER);
  CREATE TABLE IF NOT EXISTS policy(version INTEGER PRIMARY KEY,body TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS alerts(deal TEXT,revision INTEGER,kind TEXT,owner TEXT,due INTEGER,state TEXT DEFAULT 'Open',PRIMARY KEY(deal,revision,kind));
  CREATE TABLE IF NOT EXISTS replay(actor TEXT,key TEXT,body_hash TEXT,result TEXT,PRIMARY KEY(actor,key));
  ${JURY_SQLITE_SCHEMA}
`;

export function databaseUrl() {
  return process.env.DATABASE_URL?.trim() || "";
}

export function isPostgres() {
  return /^postgres(ql)?:\/\//i.test(databaseUrl());
}

/**
 * Return SQL expression extracting a JSON object field as TEXT for the active driver.
 */
export function jsonText(col, key) {
  return isPostgres()
    ? `(${col}::jsonb->>'${key}')`
    : `CAST(json_extract(${col},'$.${key}') AS TEXT)`;
}

function toPgSql(sql) {
  let idx = 0;
  let out = "";
  let inString = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (inString) {
      out += ch;
      if (ch === "'" && sql[i + 1] === "'") {
        out += "'";
        i++;
      } else if (ch === "'") {
        inString = false;
      }
    } else if (ch === "'") {
      inString = true;
      out += ch;
    } else if (ch === "?") {
      idx += 1;
      out += "$" + idx;
    } else {
      out += ch;
    }
  }
  return out;
}

const DEAL_MIGRATIONS = [
  ["invite_token", "TEXT"],
  ["invite_email_hash", "TEXT"],
  ["escrow_asset", "TEXT NOT NULL DEFAULT 'XLM'"],
  ["escrow_issuer", "TEXT"],
  ["token_contract", "TEXT"],
  ["pricing_mode", "TEXT NOT NULL DEFAULT 'ASSET_FIXED'"],
  ["display_currency", "TEXT NOT NULL DEFAULT 'VND'"],
  ["amount_minor", "TEXT"],
  ["quoted_vnd", "TEXT"],
  ["quote_id", "TEXT"],
  ["funded_amount_minor", "TEXT"],
  ["buyer_unclaimed_minor", "TEXT"],
  ["seller_unclaimed_minor", "TEXT"],
  ["payout_checked_ledger", "BIGINT"],
  ["return_delivery", "TEXT"],
];

const COLUMN_MIGRATIONS = {
  deals: DEAL_MIGRATIONS,
  sessions: [["account_id", "TEXT REFERENCES accounts(id)"]],
  accounts: [
    ["email_verified_at", "BIGINT"],
    ["policy_accepted_at", "BIGINT"],
    ["policy_version", "TEXT"],
    ["notify_updates", "INTEGER NOT NULL DEFAULT 0"],
    ["notify_deadlines", "INTEGER NOT NULL DEFAULT 0"],
    ["notify_preferences", "TEXT"],
    ["trading_restricted", "INTEGER NOT NULL DEFAULT 0"],
  ],
  challenges: [["link_session", "TEXT"]],
  account_mail: [
    ["destination", "TEXT"],
    ["last_error", "TEXT"],
  ],
  transaction_mail: [
    ["subject", "TEXT"],
    ["payload_json", "TEXT"],
    ["last_error", "TEXT"],
  ],
  settlement_proposals: [["return_fee_payer", "TEXT"]],
  evidence: [["purpose", "TEXT NOT NULL DEFAULT 'evidence'"]],
  shipments: [
    ["provider", "TEXT NOT NULL DEFAULT 'simulated'"],
    ["carrier_registered_at", "BIGINT"],
    ["carrier_next_attempt", "BIGINT NOT NULL DEFAULT 0"],
    ["carrier_attempts", "INTEGER NOT NULL DEFAULT 0"],
  ],
  carrier_events: [["provider", "TEXT NOT NULL DEFAULT 'simulated'"]],
  jury_votes_commit: [
    ["wallet_address", "TEXT"],
    ["stake_minor", "TEXT NOT NULL DEFAULT '0'"],
    ["stake_tx_hash", "TEXT"],
    ["claim_tx_hash", "TEXT"],
    ["claimed_at", "BIGINT"],
  ],
};

const migrateAccountWallets = `
  UPDATE accounts SET name=(SELECT u.name FROM users u WHERE u.address=accounts.address)
  WHERE address IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM account_wallets w WHERE w.address=accounts.address
  );
  INSERT INTO account_wallets(address,account_id)
  SELECT address,id FROM accounts WHERE address IS NOT NULL
  ON CONFLICT(address) DO NOTHING`;

function ensureSqliteMigrations(conn) {
  for (const [table, columns] of Object.entries(COLUMN_MIGRATIONS)) {
    const existing = new Set(
      conn.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name),
    );
    for (const [col, def] of columns) {
      if (!existing.has(col)) {
        conn.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
      }
    }
  }
}

async function ensurePgMigrations(client) {
  for (const [table, columns] of Object.entries(COLUMN_MIGRATIONS)) {
    for (const [col, def] of columns) {
      await client.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${col} ${def}`);
    }
  }
}

function sqliteDb() {
  const path = process.env.VPAY_DB?.trim() || DEFAULT_SQLITE_PATH;
  if (sqliteDatabase && sqlitePath === path) return sqliteDatabase;
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const conn = new DatabaseSync(path);
  conn.exec(SQLITE_SCHEMA);
  conn.exec("BEGIN IMMEDIATE");
  try {
    ensureSqliteMigrations(conn);
    conn.exec(migrateAccountWallets);
    conn.exec("COMMIT");
  } catch (error) {
    conn.exec("ROLLBACK");
    conn.close();
    throw error;
  }
  conn
    .prepare("INSERT INTO policy(version,body) VALUES(1,?) ON CONFLICT DO NOTHING")
    .run(DEFAULT_POLICY);
  sqliteDatabase = conn;
  sqlitePath = path;
  return conn;
}

async function ensurePgPool() {
  const url = databaseUrl();
  if (!pgPool || pgUrl !== url) {
    if (pgPool) await pgPool.end().catch(() => {});
    pgUrl = url;
    pgPool = new pg.Pool({
      connectionString: url,
      max: Number(process.env.PG_POOL_MAX || 10),
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 15000,
    });
    pgInitPromise = null;
  }
  if (!pgInitPromise) {
    pgInitPromise = (async () => {
      const client = await pgPool.connect();
      try {
        await client.query(PG_SCHEMA);
        await ensurePgMigrations(client);
        await client.query(migrateAccountWallets);
        await client.query(
          "INSERT INTO policy(version,body) VALUES(1,$1) ON CONFLICT DO NOTHING",
          [DEFAULT_POLICY],
        );
      } finally {
        client.release();
      }
    })().catch((err) => {
      pgInitPromise = null;
      throw err;
    });
  }
  await pgInitPromise;
  return pgPool;
}

/**
 * Ensure the configured database backend is initialized and ready.
 */
export async function initDb() {
  if (isPostgres()) {
    return ensurePgPool();
  }
  return sqliteDb();
}

export function db() {
  return isPostgres() ? pgPool : sqliteDb();
}

export async function closeDb() {
  if (sqliteDatabase) {
    sqliteDatabase.close();
    sqliteDatabase = null;
    sqlitePath = null;
  }
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
    pgUrl = null;
    pgInitPromise = null;
  }
}

export async function one(sql, ...args) {
  if (isPostgres()) {
    const store = txStore.getStore();
    const executor = store?.pg ?? (await ensurePgPool());
    const res = await executor.query(toPgSql(sql), args);
    return res.rows[0];
  }
  return sqliteDb().prepare(sql).get(...args);
}

export async function all(sql, ...args) {
  if (isPostgres()) {
    const store = txStore.getStore();
    const executor = store?.pg ?? (await ensurePgPool());
    const res = await executor.query(toPgSql(sql), args);
    return res.rows;
  }
  return sqliteDb().prepare(sql).all(...args);
}

export async function run(sql, ...args) {
  if (isPostgres()) {
    const store = txStore.getStore();
    const executor = store?.pg ?? (await ensurePgPool());
    const res = await executor.query(toPgSql(sql), args);
    return { changes: res.rowCount ?? 0 };
  }
  return sqliteDb().prepare(sql).run(...args);
}

export async function atomic(fn) {
  const existing = txStore.getStore();
  if (existing) return fn();

  if (isPostgres()) {
    const pool = await ensurePgPool();
    for (let attempt = 0; attempt < 6; attempt++) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
        const result = await txStore.run({ pg: client }, fn);
        await client.query("COMMIT");
        return result;
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        if (err?.code === "40001" && attempt < 5) {
          await new Promise((r) => setTimeout(r, 15 * (attempt + 1)));
          continue;
        }
        throw err;
      } finally {
        client.release();
      }
    }
    throw new Error("Transaction serialization retries exhausted");
  }

  const prev = sqliteTxQueue;
  let release;
  sqliteTxQueue = new Promise((resolveQueue) => {
    release = resolveQueue;
  });
  await prev;
  try {
    const conn = sqliteDb();
    conn.exec("BEGIN IMMEDIATE");
    try {
      const result = await txStore.run({ sqlite: true }, fn);
      conn.exec("COMMIT");
      return result;
    } catch (err) {
      conn.exec("ROLLBACK");
      throw err;
    }
  } finally {
    release();
  }
}

let notificationDispatcherPromise = null;
function loadNotificationDispatcher() {
  return (notificationDispatcherPromise ??= import("./notifications.mjs"));
}

export async function log(deal, actor, kind, body = {}, scope = "parties") {
  const at = now();
  const insert = "INSERT INTO events(deal,actor,kind,body,scope,at) VALUES(?,?,?,?,?,?)";
  const args = [deal, actor, kind, JSON.stringify(body), scope, at];
  return atomic(async () => {
    const inserted = await one(insert + " RETURNING id", ...args);
    const { dispatchEventNotifications } = await loadNotificationDispatcher();
    await dispatchEventNotifications({
      eventId: inserted?.id ?? null,
      deal,
      actor,
      kind,
      body,
      scope,
      at,
    });
    return inserted;
  });
}

export async function alert(deal, kind, owner = "admin") {
  const result = await run(
    "INSERT INTO alerts(deal,revision,kind,owner,due) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING",
    deal.id,
    deal.revision,
    kind,
    owner,
    now() + deal.terms.review,
  );
  if (result.changes) await log(deal.id, "system", kind, { owner }, "staff");
}

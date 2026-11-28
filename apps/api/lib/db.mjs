import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { now } from "./common.mjs";

let database;
export function db() {
  if (database) return database;
  const path = process.env.VPAY_DB || resolve("data", "vpay.sqlite");
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const conn = new DatabaseSync(path);
  conn.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS users(address TEXT PRIMARY KEY, name TEXT NOT NULL, disabled INTEGER DEFAULT 0,
      resolver INTEGER DEFAULT 0, joined INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS challenges(id TEXT PRIMARY KEY,address TEXT NOT NULL,message TEXT NOT NULL,expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,address TEXT REFERENCES users,created INTEGER NOT NULL,expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS deals(id TEXT PRIMARY KEY,seller TEXT NOT NULL REFERENCES users,buyer TEXT REFERENCES users,
      invite TEXT UNIQUE,invite_until INTEGER NOT NULL,reserved_until INTEGER,version INTEGER NOT NULL DEFAULT 1,
      phase TEXT NOT NULL DEFAULT 'AwaitingBuyer',revision INTEGER NOT NULL DEFAULT 0,deadline INTEGER NOT NULL DEFAULT 0,
      assigned TEXT,buyer_share TEXT NOT NULL DEFAULT '0',chain_since INTEGER,checked INTEGER NOT NULL DEFAULT 0,
      next_check INTEGER NOT NULL DEFAULT 0,contract TEXT,created INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS deal_buyer ON deals(buyer);
    CREATE INDEX IF NOT EXISTS deal_seller ON deals(seller);
    CREATE INDEX IF NOT EXISTS deal_due ON deals(next_check);
    CREATE TABLE IF NOT EXISTS terms(deal TEXT REFERENCES deals,version INTEGER,hash TEXT NOT NULL,body TEXT NOT NULL,PRIMARY KEY(deal,version));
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
  `);
  conn.prepare("INSERT OR IGNORE INTO policy VALUES(1,?)").run(
    JSON.stringify({
      inspection: 259200,
      ship_window: 259200,
      return_window: 604800,
      reserve: 900,
      invite: 604800,
      review: 172800,
    }),
  );
  database = conn;
  return conn;
}
export const one = (sql, ...args) =>
  db()
    .prepare(sql)
    .get(...args);
export const all = (sql, ...args) =>
  db()
    .prepare(sql)
    .all(...args);
export const run = (sql, ...args) =>
  db()
    .prepare(sql)
    .run(...args);
export function atomic(fn) {
  db().exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db().exec("COMMIT");
    return result;
  } catch (err) {
    db().exec("ROLLBACK");
    throw err;
  }
}
export function log(deal, actor, kind, body = {}, scope = "parties") {
  run(
    "INSERT INTO events(deal,actor,kind,body,scope,at) VALUES(?,?,?,?,?,?)",
    deal,
    actor,
    kind,
    JSON.stringify(body),
    scope,
    now(),
  );
}
export function alert(deal, kind, owner = "admin") {
  const result = run(
    "INSERT OR IGNORE INTO alerts(deal,revision,kind,owner,due) VALUES(?,?,?,?,?)",
    deal.id,
    deal.revision,
    kind,
    owner,
    now() + deal.terms.review,
  );
  if (result.changes) log(deal.id, "system", kind, { owner }, "staff");
}

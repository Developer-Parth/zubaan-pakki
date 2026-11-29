// SQLite storage (node:sqlite, built into Node 22+). No external service, no keys.
const { DatabaseSync } = require("node:sqlite");
const crypto = require("crypto");

function open(file) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS deals (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      status TEXT NOT NULL,            -- pending | agreed | cancelled
      version INTEGER NOT NULL,
      transcript TEXT NOT NULL,
      terms_json TEXT NOT NULL,
      delivery_resolved TEXT,
      terms_hash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS parties (
      deal_id TEXT NOT NULL REFERENCES deals(id),
      role TEXT NOT NULL,              -- broker | buyer | seller
      token_hash TEXT NOT NULL UNIQUE,
      approved_version INTEGER,        -- version this party last approved, NULL if none
      approved_at TEXT,
      PRIMARY KEY (deal_id, role)
    );
    CREATE TABLE IF NOT EXISTS audit (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      deal_id TEXT NOT NULL,
      ts TEXT NOT NULL,
      event TEXT NOT NULL,
      actor TEXT NOT NULL,
      detail TEXT NOT NULL,
      prev_hash TEXT NOT NULL,
      hash TEXT NOT NULL
    );
  `);
  return db;
}

const sha = s => crypto.createHash("sha256").update(s).digest("hex");

function audit(db, dealId, event, actor, detail) {
  const last = db.prepare("SELECT hash FROM audit WHERE deal_id = ? ORDER BY seq DESC LIMIT 1").get(dealId);
  const prev = last ? last.hash : "genesis";
  const ts = new Date().toISOString();
  const d = JSON.stringify(detail || {});
  const hash = sha([prev, dealId, ts, event, actor, d].join("|"));
  db.prepare("INSERT INTO audit (deal_id, ts, event, actor, detail, prev_hash, hash) VALUES (?,?,?,?,?,?,?)")
    .run(dealId, ts, event, actor, d, prev, hash);
}

// Recompute the chain; returns true when no audit row was altered or removed.
function verifyAudit(db, dealId) {
  let prev = "genesis";
  for (const r of db.prepare("SELECT * FROM audit WHERE deal_id = ? ORDER BY seq").all(dealId)) {
    if (r.prev_hash !== prev) return false;
    if (sha([prev, dealId, r.ts, r.event, r.actor, r.detail].join("|")) !== r.hash) return false;
    prev = r.hash;
  }
  return true;
}

module.exports = { open, audit, verifyAudit, sha };

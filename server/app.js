// Zubaan Pakki API + static server. Node 22+, no npm packages, no secret keys.
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { open, audit, verifyAudit, sha } = require("./db.js");
const { HttpError, validateTerms, validateTranscript, validateAmend, resolveDelivery } = require("./validate.js");
const { REQUIRED_TERMS } = require("../parser.js");

const ROOT = path.join(__dirname, "..");
const ROLES = ["broker", "buyer", "seller"];
const STATIC = {
  "/": "index.html", "/index.html": "index.html", "/party.html": "party.html", "/app.js": "app.js",
  "/party.js": "party.js", "/client.js": "client.js", "/parser.js": "parser.js", "/styles.css": "styles.css", "/sw.js": "sw.js",
  "/manifest.webmanifest": "manifest.webmanifest", "/demo.html": "demo.html",
};
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".webmanifest": "application/manifest+json" };
const MAX_BODY = 16 * 1024;

function createServer({ dbFile = ":memory:", rateLimit = { windowMs: 60000, max: 240, createMax: 30 } } = {}) {
  const db = open(dbFile);
  const hits = new Map();   // ip -> { all: [ts], create: [ts] }

  function limited(ip, creating) {
    const now = Date.now();
    const h = hits.get(ip) || { all: [], create: [] };
    h.all = h.all.filter(t => now - t < rateLimit.windowMs);
    h.create = h.create.filter(t => now - t < rateLimit.windowMs);
    h.all.push(now); if (creating) h.create.push(now);
    hits.set(ip, h);
    return h.all.length > rateLimit.max || h.create.length > rateLimit.createMax;
  }

  const termsHash = (terms, resolved) => sha(JSON.stringify([REQUIRED_TERMS.map(t => [t.key, terms[t.key]]), resolved || null]));
  const newToken = () => crypto.randomBytes(24).toString("base64url");

  function getDeal(id) {
    if (!/^[A-Za-z0-9_-]{6,40}$/.test(id)) return null;
    return db.prepare("SELECT * FROM deals WHERE id = ?").get(id) || null;
  }

  // Returns the caller's role, or throws the same 404 for unknown deal and wrong token.
  function authorize(req, id) {
    const deal = getDeal(id);
    const tok = req.headers["x-party-token"];
    if (!deal || typeof tok !== "string" || tok.length < 16 || tok.length > 100) throw new HttpError(404, "not_found", "deal not found");
    const h = Buffer.from(sha(tok), "hex");
    for (const p of db.prepare("SELECT * FROM parties WHERE deal_id = ?").all(id)) {
      const ph = Buffer.from(p.token_hash, "hex");
      if (ph.length === h.length && crypto.timingSafeEqual(ph, h)) return { deal, party: p };
    }
    throw new HttpError(404, "not_found", "deal not found");
  }

  function view(deal, role) {
    const parties = db.prepare("SELECT role, approved_version FROM parties WHERE deal_id = ?").all(deal.id);
    const approvals = {};
    for (const p of parties) approvals[p.role] = p.approved_version === deal.version;
    return {
      id: deal.id, status: deal.status, version: deal.version, you: role,
      transcript: deal.transcript, terms: JSON.parse(deal.terms_json), deliveryResolved: deal.delivery_resolved,
      termsHash: deal.terms_hash, approvals, createdAt: deal.created_at,
    };
  }

  function settle(deal) {
    const ps = db.prepare("SELECT approved_version FROM parties WHERE deal_id = ?").all(deal.id);
    if (deal.status === "pending" && ps.length === 3 && ps.every(p => p.approved_version === deal.version)) {
      db.prepare("UPDATE deals SET status = 'agreed' WHERE id = ?").run(deal.id);
      audit(db, deal.id, "agreed", "system", { version: deal.version, termsHash: deal.terms_hash });
    }
  }

  const tx = fn => { db.exec("BEGIN IMMEDIATE"); try { const r = fn(); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; } };

  const routes = [
    ["POST", /^\/api\/deals$/, async (req, body) => {
      if (!body || body.brokerConfirmed !== true) throw new HttpError(400, "broker_not_confirmed", "brokerConfirmed must be true");
      const transcript = validateTranscript(body.transcript);
      const terms = validateTerms(body.terms);
      const resolved = resolveDelivery(terms.delivery) || null;
      const id = crypto.randomBytes(9).toString("base64url");
      const tokens = { broker: newToken(), buyer: newToken(), seller: newToken() };
      const now = new Date().toISOString();
      tx(() => {
        db.prepare("INSERT INTO deals (id, created_at, status, version, transcript, terms_json, delivery_resolved, terms_hash) VALUES (?,?,?,?,?,?,?,?)")
          .run(id, now, "pending", 1, transcript, JSON.stringify(terms), resolved, termsHash(terms, resolved));
        for (const r of ROLES) {
          db.prepare("INSERT INTO parties (deal_id, role, token_hash, approved_version, approved_at) VALUES (?,?,?,?,?)")
            .run(id, r, sha(tokens[r]), r === "broker" ? 1 : null, r === "broker" ? now : null);
        }
        audit(db, id, "created", "broker", { version: 1 });
      });
      return [201, { id, tokens, deal: view(getDeal(id), "broker") }];
    }],
    ["GET", /^\/api\/deals\/([^/]+)$/, async (req, body, m) => {
      const { deal, party } = authorize(req, m[1]);
      return [200, { deal: view(deal, party.role) }];
    }],
    ["POST", /^\/api\/deals\/([^/]+)\/confirm$/, async (req, body, m) => {
      return tx(() => {
        const { deal, party } = authorize(req, m[1]);
        if (deal.status !== "pending") throw new HttpError(409, "not_pending", "deal is " + deal.status);
        if (!body || body.version !== deal.version) throw new HttpError(409, "stale_version", "the deal changed; current version is " + deal.version);
        db.prepare("UPDATE parties SET approved_version = ?, approved_at = ? WHERE deal_id = ? AND role = ?")
          .run(deal.version, new Date().toISOString(), deal.id, party.role);
        audit(db, deal.id, "confirmed", party.role, { version: deal.version });
        settle(deal);
        return [200, { deal: view(getDeal(deal.id), party.role) }];
      });
    }],
    ["POST", /^\/api\/deals\/([^/]+)\/amend$/, async (req, body, m) => {
      return tx(() => {
        const { deal, party } = authorize(req, m[1]);
        if (deal.status !== "pending") throw new HttpError(409, "not_pending", "deal is " + deal.status);
        if (!body || body.version !== deal.version) throw new HttpError(409, "stale_version", "the deal changed; current version is " + deal.version);
        const terms = JSON.parse(deal.terms_json);
        const a = validateAmend(body, terms);
        const before = terms[a.term];
        terms[a.term] = a.value;
        const t2 = validateTerms(terms);   // whole note must still be valid (e.g. delivery date)
        const resolved = a.term === "delivery" ? (resolveDelivery(t2.delivery) || null) : deal.delivery_resolved;
        const version = deal.version + 1;
        db.prepare("UPDATE deals SET version = ?, terms_json = ?, delivery_resolved = ?, terms_hash = ? WHERE id = ?")
          .run(version, JSON.stringify(t2), resolved, termsHash(t2, resolved), deal.id);
        db.prepare("UPDATE parties SET approved_version = NULL, approved_at = NULL WHERE deal_id = ?").run(deal.id);
        audit(db, deal.id, "amended", party.role, { term: a.term, from: before, to: a.value, version });
        return [200, { deal: view(getDeal(deal.id), party.role) }];
      });
    }],
    ["POST", /^\/api\/deals\/([^/]+)\/cancel$/, async (req, body, m) => {
      return tx(() => {
        const { deal, party } = authorize(req, m[1]);
        if (party.role !== "broker") throw new HttpError(403, "broker_only", "only the broker can cancel");
        if (deal.status !== "pending") throw new HttpError(409, "not_pending", "deal is " + deal.status);
        db.prepare("UPDATE deals SET status = 'cancelled' WHERE id = ?").run(deal.id);
        audit(db, deal.id, "cancelled", "broker", { version: deal.version });
        return [200, { deal: view(getDeal(deal.id), "broker") }];
      });
    }],
    ["GET", /^\/api\/deals\/([^/]+)\/history$/, async (req, body, m) => {
      const { deal } = authorize(req, m[1]);
      const rows = db.prepare("SELECT ts, event, actor, detail FROM audit WHERE deal_id = ? ORDER BY seq").all(deal.id)
        .map(r => ({ ts: r.ts, event: r.event, actor: r.actor, detail: JSON.parse(r.detail) }));
      // chainIntact only detects accidental or casual edits of stored rows; it is not tamper-proof.
      return [200, { history: rows, chainIntact: verifyAudit(db, deal.id) }];
    }],
    ["GET", /^\/api\/health$/, async () => [200, { ok: true }]],
  ];

  function readBody(req) {
    return new Promise((resolve, reject) => {
      if (req.method !== "POST") return resolve(null);
      let size = 0, tooBig = false; const chunks = [];
      req.on("data", c => { size += c.length; if (size > MAX_BODY) { tooBig = true; chunks.length = 0; } else if (!tooBig) chunks.push(c); });
      req.on("end", () => {
        if (tooBig) return reject(new HttpError(413, "too_large", "body too large"));
        const s = Buffer.concat(chunks).toString("utf8");
        if (!s) return resolve({});
        try { const j = JSON.parse(s); resolve(j && typeof j === "object" ? j : {}); }
        catch { reject(new HttpError(400, "bad_json", "body is not valid JSON")); }
      });
      req.on("error", reject);
    });
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    const send = (status, obj, extra = {}) => {
      const b = JSON.stringify(obj);
      res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...extra });
      res.end(b);
    };
    try {
      if (url.pathname.startsWith("/api/")) {
        const ip = req.socket.remoteAddress || "?";
        if (limited(ip, req.method === "POST" && url.pathname === "/api/deals")) throw new HttpError(429, "rate_limited", "too many requests, slow down");
        const route = routes.find(r => r[0] === req.method && r[1].test(url.pathname));
        if (!route) {
          if (routes.some(r => r[1].test(url.pathname))) throw new HttpError(405, "method_not_allowed", "method not allowed");
          throw new HttpError(404, "not_found", "no such endpoint");
        }
        const body = await readBody(req);
        const [status, out] = await route[2](req, body, url.pathname.match(route[1]));
        return send(status, out);
      }
      if (req.method !== "GET" && req.method !== "HEAD") throw new HttpError(405, "method_not_allowed", "method not allowed");
      const file = STATIC[url.pathname];
      if (!file) throw new HttpError(404, "not_found", "not found");
      const data = fs.readFileSync(path.join(ROOT, file));
      res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream", "cache-control": "no-cache", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" });
      res.end(req.method === "HEAD" ? undefined : data);
    } catch (e) {
      if (e instanceof HttpError) return send(e.status, { error: { code: e.code, message: e.message, ...(e.missing ? { missing: e.missing } : {}) } });
      console.error("internal error", e && e.message);
      send(500, { error: { code: "internal", message: "something went wrong" } });
    }
  });
  server.db = db;
  return server;
}

module.exports = { createServer };

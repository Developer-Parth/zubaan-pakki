// API tests against a real HTTP server and a real SQLite file.
// Run: node tests/api.test.js   (Node 22+)
const os = require("os");
const fs = require("fs");
const path = require("path");
const { createServer } = require("../server/app.js");

let fails = 0, passes = 0;
const ok = (name, cond, extra) => { if (cond) passes++; else { fails++; console.log("FAIL " + name + (extra ? " " + JSON.stringify(extra) : "")); } };

const TERMS = {
  party: "Rahul Tex", quantity: "10000 meter", fabric: "60x60 cambric", rate: "₹108/metre", gst: "GST extra",
  freight: "Freight buyer ka", cashDiscount: "2% kasar", foldLength: "90 cm", shade: "grey", paymentDays: "30 din",
  delivery: "30 tarikh tak (30 november 2026)",
};

function start(file, opts) {
  const s = createServer({ dbFile: file, ...opts });
  return new Promise(r => s.listen(0, "127.0.0.1", () => r({ s, base: "http://127.0.0.1:" + s.address().port })));
}
const stop = ({ s }) => new Promise(r => { s.db.close(); s.close(r); });
async function call(base, method, p, { token, body, raw } = {}) {
  const r = await fetch(base + p, { method, headers: { ...(token ? { "x-party-token": token } : {}), "content-type": "application/json" }, body: raw !== undefined ? raw : body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text, headers: r.headers };
}

(async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "zp-")), "t.db");
  let srv = await start(file);
  let { base } = srv;

  // --- validation and errors ---
  let r = await call(base, "POST", "/api/deals", { body: { transcript: "x", terms: TERMS } });
  ok("create needs brokerConfirmed", r.status === 400 && r.json.error.code === "broker_not_confirmed", r.json);
  r = await call(base, "POST", "/api/deals", { body: { brokerConfirmed: true, transcript: "x", terms: { ...TERMS, gst: "" } } });
  ok("missing term rejected with list", r.status === 400 && r.json.error.missing && r.json.error.missing[0] === "gst", r.json);
  r = await call(base, "POST", "/api/deals", { body: { brokerConfirmed: true, transcript: "x", terms: { ...TERMS, delivery: "kal" } } });
  ok("bare kal rejected", r.status === 400 && r.json.error.code === "ambiguous_delivery", r.json);
  r = await call(base, "POST", "/api/deals", { body: { brokerConfirmed: true, transcript: "x", terms: { ...TERMS, rate: "bahut" } } });
  ok("rate without number rejected", r.status === 400 && r.json.error.code === "bad_rate", r.json);
  r = await call(base, "POST", "/api/deals", { body: { brokerConfirmed: true, transcript: "x", terms: { ...TERMS, extra: "y" } } });
  ok("unknown term rejected", r.status === 400 && r.json.error.code === "unknown_term", r.json);
  r = await call(base, "POST", "/api/deals", { raw: "{not json" });
  ok("bad JSON is 400", r.status === 400 && r.json.error.code === "bad_json");
  r = await call(base, "POST", "/api/deals", { raw: JSON.stringify({ transcript: "a".repeat(40000) }) });
  ok("oversize body is 413", r.status === 413, r.status);
  r = await call(base, "PUT", "/api/deals");
  ok("wrong method is 405", r.status === 405);
  r = await call(base, "GET", "/api/nothing");
  ok("unknown endpoint is 404 JSON", r.status === 404 && r.json.error.code === "not_found");

  // --- create and isolation ---
  const mk = async (transcript = "Rahul Tex ko 60x60 cambric") => (await call(base, "POST", "/api/deals", { body: { brokerConfirmed: true, transcript, terms: TERMS } })).json;
  const A = await mk(), B = await mk("deal B");
  ok("create returns 3 tokens", A.tokens && A.tokens.broker && A.tokens.buyer && A.tokens.seller && new Set(Object.values(A.tokens)).size === 3);
  ok("broker pre-approved v1, others not", A.deal.approvals.broker === true && A.deal.approvals.buyer === false && A.deal.approvals.seller === false);
  ok("delivery date frozen at creation", typeof A.deal.deliveryResolved === "string" || A.deal.deliveryResolved === null);
  r = await call(base, "GET", `/api/deals/${A.id}`);
  ok("no token is 404", r.status === 404);
  r = await call(base, "GET", `/api/deals/${A.id}`, { token: B.tokens.buyer });
  ok("token of another deal is 404", r.status === 404);
  r = await call(base, "GET", `/api/deals/${A.id}`, { token: "x".repeat(32) });
  ok("wrong token same 404 as unknown deal", r.status === 404 && JSON.stringify((await call(base, "GET", "/api/deals/nonexistent1", { token: "x".repeat(32) })).json) === JSON.stringify(r.json));
  r = await call(base, "GET", `/api/deals/${A.id}`, { token: A.tokens.buyer });
  ok("buyer can read, role is buyer", r.status === 200 && r.json.deal.you === "buyer");
  ok("view never contains any token or token hash", !/token/i.test(r.text) && !r.text.includes(A.tokens.buyer) && !r.text.includes(A.tokens.seller) && !r.text.includes(A.tokens.broker));
  r = await call(base, "GET", `/api/deals/${A.id}/history`, { token: A.tokens.seller });
  ok("history has no token material", r.status === 200 && !r.text.includes(A.tokens.seller) && !r.text.includes(A.tokens.buyer) && !r.text.includes(A.tokens.broker) && r.json.history.length === 1);
  r = await call(base, "POST", `/api/deals/${A.id}/cancel`, { token: A.tokens.buyer, body: {} });
  ok("buyer cannot cancel", r.status === 403 && r.json.error.code === "broker_only");

  // --- confirm flow ---
  r = await call(base, "POST", `/api/deals/${A.id}/confirm`, { token: A.tokens.buyer, body: { version: 99 } });
  ok("stale version rejected", r.status === 409 && r.json.error.code === "stale_version");
  r = await call(base, "POST", `/api/deals/${A.id}/confirm`, { token: A.tokens.buyer, body: { version: 1 } });
  ok("buyer confirms", r.status === 200 && r.json.deal.approvals.buyer === true && r.json.deal.status === "pending");
  r = await call(base, "POST", `/api/deals/${A.id}/confirm`, { token: A.tokens.seller, body: { version: 1 } });
  ok("all three confirm -> agreed", r.status === 200 && r.json.deal.status === "agreed");
  const hash1 = r.json.deal.termsHash;
  r = await call(base, "POST", `/api/deals/${A.id}/amend`, { token: A.tokens.buyer, body: { version: 1, term: "rate", value: "110" } });
  ok("agreed deal cannot be amended", r.status === 409 && r.json.error.code === "not_pending");
  r = await call(base, "POST", `/api/deals/${A.id}/confirm`, { token: A.tokens.buyer, body: { version: 1 } });
  ok("agreed deal cannot be re-confirmed", r.status === 409);

  // --- amendments and races ---
  const C = await mk("deal C");
  await call(base, "POST", `/api/deals/${C.id}/confirm`, { token: C.tokens.buyer, body: { version: 1 } });
  r = await call(base, "POST", `/api/deals/${C.id}/amend`, { token: C.tokens.seller, body: { version: 1, term: "rate", value: "110" } });
  ok("rate amendment without basis is refused (old rate had /metre) and changes nothing", r.status === 422 && r.json.error.code === "rate_basis_needed" && (await call(base, "GET", `/api/deals/${C.id}`, { token: C.tokens.seller })).json.deal.version === 1, r.json);
  r = await call(base, "POST", `/api/deals/${C.id}/amend`, { token: C.tokens.seller, body: { version: 1, term: "rate", value: "110 rupaye per metre" } });
  ok("amend bumps version, resets all approvals", r.status === 200 && r.json.deal.version === 2 && r.json.deal.terms.rate === "₹110/metre" && Object.values(r.json.deal.approvals).every(v => v === false), r.json);
  ok("amend changes terms hash", r.json.deal.termsHash !== hash1);
  r = await call(base, "POST", `/api/deals/${C.id}/confirm`, { token: C.tokens.buyer, body: { version: 1 } });
  ok("confirming the old version after amend is stale", r.status === 409 && r.json.error.code === "stale_version");
  r = await call(base, "POST", `/api/deals/${C.id}/amend`, { token: C.tokens.buyer, body: { version: 2, term: "rate", value: "bahut" } });
  ok("unparseable amendment is 422 and changes nothing", r.status === 422 && (await call(base, "GET", `/api/deals/${C.id}`, { token: C.tokens.buyer })).json.deal.version === 2);
  r = await call(base, "POST", `/api/deals/${C.id}/amend`, { token: C.tokens.buyer, body: { version: 2, term: "delivery", value: "kal" } });
  ok("amending delivery to bare kal is refused", r.status >= 400 && r.status < 500, r.json);
  // two parties amend at the same time from version 2: exactly one wins, the other gets stale_version
  const [x, y] = await Promise.all([
    call(base, "POST", `/api/deals/${C.id}/amend`, { token: C.tokens.buyer, body: { version: 2, term: "shade", value: "red" } }),
    call(base, "POST", `/api/deals/${C.id}/amend`, { token: C.tokens.seller, body: { version: 2, term: "shade", value: "blue" } }),
  ]);
  ok("concurrent amend: one wins, one stale", [x.status, y.status].sort().join() === "200,409", [x.status, y.status]);
  const cur = (await call(base, "GET", `/api/deals/${C.id}`, { token: C.tokens.broker })).json.deal;
  ok("concurrent amend leaves version 3", cur.version === 3, cur.version);
  // concurrent confirms on the same version all land
  const cs = await Promise.all(["broker", "buyer", "seller"].map(role => call(base, "POST", `/api/deals/${C.id}/confirm`, { token: C.tokens[role], body: { version: 3 } })));
  ok("concurrent confirms all succeed", cs.every(c => c.status === 200));
  ok("deal agreed after concurrent confirms", (await call(base, "GET", `/api/deals/${C.id}`, { token: C.tokens.broker })).json.deal.status === "agreed");
  r = await call(base, "GET", `/api/deals/${C.id}/history`, { token: C.tokens.buyer });
  ok("history lists events in order", r.json.history.map(h => h.event).join() === "created,confirmed,amended,amended,confirmed,confirmed,confirmed,agreed", r.json.history.map(h => h.event).join());
  ok("audit chain verifies", r.json.chainIntact === true);

  // --- cancel ---
  const D = await mk("deal D");
  r = await call(base, "POST", `/api/deals/${D.id}/cancel`, { token: D.tokens.broker, body: {} });
  ok("broker cancels", r.status === 200 && r.json.deal.status === "cancelled");
  r = await call(base, "POST", `/api/deals/${D.id}/confirm`, { token: D.tokens.buyer, body: { version: 1 } });
  ok("cancelled deal cannot be confirmed", r.status === 409);

  // --- editing a stored audit row is detected by the chain check ---
  srv.s.db.prepare("UPDATE audit SET detail = '{\"x\":1}' WHERE deal_id = ? AND seq = (SELECT MIN(seq) FROM audit WHERE deal_id = ?)").run(D.id, D.id);
  ok("edited audit row is detected", (await call(base, "GET", `/api/deals/${D.id}/history`, { token: D.tokens.broker })).json.chainIntact === false);

  // --- persistence across restart; tokens still work, hashed at rest ---
  await stop(srv);
  srv = await start(file); base = srv.base;
  r = await call(base, "GET", `/api/deals/${C.id}`, { token: C.tokens.seller });
  ok("deal and token survive restart", r.status === 200 && r.json.deal.status === "agreed" && r.json.deal.version === 3);
  const dump = fs.readFileSync(file).toString("latin1") + (fs.existsSync(file + "-wal") ? fs.readFileSync(file + "-wal").toString("latin1") : "");
  ok("raw tokens are not stored in the database file", !dump.includes(A.tokens.buyer) && !dump.includes(C.tokens.seller));

  // --- static + headers ---
  r = await call(base, "GET", "/parser.js");
  ok("static file served", r.status === 200 && /parseDeal/.test(r.text) && r.headers.get("x-content-type-options") === "nosniff");
  r = await call(base, "GET", "/../server/db.js");
  ok("no path traversal / server source not served", r.status === 404);
  r = await call(base, "GET", "/data/zubaan.db");
  ok("database file not served", r.status === 404);
  r = await call(base, "GET", `/api/deals/${C.id}`, { token: C.tokens.seller });
  ok("api responses are no-store", r.headers.get("cache-control") === "no-store");
  await stop(srv);

  // --- rate limit ---
  const lim = await start(":memory:", { rateLimit: { windowMs: 60000, max: 5, createMax: 30 } });
  const codes = [];
  for (let i = 0; i < 8; i++) codes.push((await call(lim.base, "GET", "/api/health")).status);
  ok("rate limit returns 429 after the cap", codes.slice(0, 5).every(c => c === 200) && codes.slice(5).every(c => c === 429), codes);
  await stop(lim);

  console.log(`${passes} PASS, ${fails} FAIL`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log("ERROR", e); process.exit(1); });

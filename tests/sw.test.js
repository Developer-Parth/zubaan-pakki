// Service worker: network first (updates reach users), cache only as offline fallback.
const fs = require("fs");
const vm = require("vm");
const src = fs.readFileSync(__dirname + "/../sw.js", "utf8");
const listeners = {};
const store = new Map();
let online = true;
const caches = {
  open: async () => ({ addAll: async () => {}, put: async (req, res) => { store.set(req.url, res); } }),
  match: async req => store.get(req.url),
  keys: async () => [], delete: async () => true
};
const ctx = {
  self: { addEventListener: (n, f) => { listeners[n] = f; }, skipWaiting() {}, clients: { claim() {} } },
  caches,
  fetch: async req => { if (!online) throw new Error("offline"); return { url: req.url, body: "fresh", clone() { return this; } }; },
};
vm.createContext(ctx);
vm.runInContext(src, ctx);
let fails = 0;
const expect = (n, c) => { if (!c) { fails++; console.log("FAIL " + n); } };
const run = async req => { let p; listeners.fetch({ request: req, respondWith: x => { p = x; } }); return p; };
(async () => {
  expect("cache name bumped", /zubaan-pakki-v2/.test(src));
  const online1 = await run({ url: "/app.js" });
  expect("online returns fresh network copy", online1.body === "fresh");
  await new Promise(r => setTimeout(r, 20));
  expect("fresh copy stored for offline", store.has("/app.js"));
  store.set("/app.js", { body: "cached" });
  const stillFresh = await run({ url: "/app.js" });
  expect("online prefers network over stale cache", stillFresh.body === "fresh");
  online = false;
  store.set("/app.js", { body: "cached" });
  const off = await run({ url: "/app.js" });
  expect("offline falls back to cache", off.body === "cached");
  console.log(fails ? fails + " failure(s)" : "all sw cases pass");
  process.exit(fails ? 1 : 0);
})();

// Offline shell: deal notes work without internet (data is on-device).
// Voice recognition itself still needs internet - Chrome sends audio to its service.
const CACHE = "zubaan-pakki-v3";
const SHELL = ["./", "index.html", "styles.css", "parser.js", "app.js", "client.js", "party.html", "party.js", "manifest.webmanifest"];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  // network first so updated code reaches users; cache is the offline fallback
  if (new URL(e.request.url).pathname.startsWith("/api/") || e.request.method !== "GET") return;
  e.respondWith(fetch(e.request).then(res => {
    const copy = res.clone();
    caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});

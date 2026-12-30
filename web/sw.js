// KOM Pacer – Service Worker: App startet sofort und auch ohne Netz; Kartenkacheln werden zwischengespeichert.
const SHELL = "kp-shell-v1", TILES = "kp-tiles-v1", TILE_MAX = 1500;
const FILES = ["./", "index.html", "native.js", "core.js", "app.js", "nav.js", "strava.js", "training.js", "radar.js", "vendor/leaflet.js", "vendor/leaflet.css", "icon.png", "manifest.webmanifest"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== SHELL && k !== TILES).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

const stamp = (r) => (r ? r.headers.get("etag") || r.headers.get("last-modified") || "" : "");
// App-Dateien: sofort aus dem Speicher antworten, im Hintergrund die neue Fassung holen
async function shell(req) {
  const cache = await caches.open(SHELL);
  const key = new URL(req.url); key.search = "";
  const hit = await cache.match(key.href);
  const fresh = fetch(key.href, { cache: "no-cache" }).then(async (res) => {
    if (res && res.ok) {
      const changed = hit && stamp(hit) && stamp(res) && stamp(hit) !== stamp(res);
      await cache.put(key.href, res.clone());
      if (changed) for (const c of await self.clients.matchAll()) c.postMessage({ type: "update" });
    }
    return res;
  });
  if (hit) { fresh.catch(() => {}); return hit; }
  return fresh;
}
// Kartenkacheln: zuerst aus dem Speicher, sonst Netz; Speicher bleibt begrenzt
async function tile(req) {
  const cache = await caches.open(TILES);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res && (res.ok || res.type === "opaque")) {
    cache.put(req, res.clone()).then(async () => {
      if (Math.random() < 0.05) { const ks = await cache.keys(); for (const k of ks.slice(0, Math.max(0, ks.length - TILE_MAX))) cache.delete(k); }
    }).catch(() => {});
  }
  return res;
}
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const u = new URL(req.url);
  if (u.origin === self.location.origin) e.respondWith(shell(req));
  else if (u.hostname === "tile.openstreetmap.org") e.respondWith(tile(req));
});

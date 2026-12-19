// Blip : garde l'app sur le téléphone pour qu'elle s'ouvre même sans réseau.
// La page passe toujours par le réseau d'abord (les mises à jour arrivent tout de suite),
// et ne tombe sur la copie gardée que si le réseau ne répond pas.
const VER = new URL(self.location).searchParams.get("v") || "0";
const CACHE = "blip-" + VER;
const CORE = [
  "./",
  "index.html",
  "manifest.json",
  "icon-180.png?v=2",
  "icon-192.png",
  "icon-512.png?v=2",
  "vendor/maplibre-4.7.1/maplibre-gl.js",
  "vendor/maplibre-4.7.1/maplibre-gl.css",
  "vendor/supabase-js-2.120.0.mjs",
  "vendor/opening_hours-3.16.0.mjs"
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k.startsWith("blip-") && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;           // tuiles, itinéraires, Supabase : jamais en cache ici
  if (url.pathname.endsWith("/version.txt")) return;    // sert à détecter les mises à jour

  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then(r => {
          if (r.ok) { const cp = r.clone(); caches.open(CACHE).then(c => c.put("index.html", cp)); }
          return r;
        })
        .catch(() => caches.match("index.html", { ignoreSearch: true }))
    );
    return;
  }

  if (url.pathname.includes("/vendor/")) {               // fichiers versionnés par leur nom : cache d'abord
    e.respondWith(
      caches.match(req).then(hit => hit || fetch(req).then(r => {
        if (r.ok) { const cp = r.clone(); caches.open(CACHE).then(c => c.put(req, cp)); }
        return r;
      }))
    );
    return;
  }

  // Le reste (icônes, manifeste, mentions légales) : réseau d'abord, copie gardée sinon.
  e.respondWith(
    fetch(req)
      .then(r => {
        if (r.ok) { const cp = r.clone(); caches.open(CACHE).then(c => c.put(req, cp)); }
        return r;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }))
  );
});

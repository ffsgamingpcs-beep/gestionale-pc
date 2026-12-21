// Service worker: rende il gestionale installabile e lo apre anche con rete assente o lenta.
// Strategia: prima la rete (così vedi sempre l'ultima versione), la copia salvata solo se la rete non risponde.
// I dati (Supabase) non passano di qui: arrivano sempre dal cloud.
const CACHE = "gestionale-v1";
const FILE = ["./", "./index.html", "./manifest.webmanifest", "./icona-192.png", "./icona-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== CACHE).map((x) => caches.delete(x)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  const nostro = url.origin === self.location.origin || url.hostname === "esm.sh";
  if (e.request.method !== "GET" || !nostro) return;
  e.respondWith(
    fetch(e.request)
      .then((r) => { if (r.ok) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copia)); } return r; })
      .catch(() => caches.match(e.request).then((r) => r ?? caches.match("./index.html")))
  );
});

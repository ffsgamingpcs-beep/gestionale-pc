// Service worker: rende il gestionale installabile e lo apre anche con rete assente o lenta.
// Strategia: prima la rete (così vedi sempre l'ultima versione), la copia salvata solo se la rete non risponde.
// I dati (Supabase) non passano di qui: arrivano sempre dal cloud.
const CACHE = "gestionale-v6";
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
    // le pagine del gestionale si ricontrollano sempre sul server (niente versione vecchia dalla cache del browser)
    fetch(url.origin === self.location.origin ? new Request(e.request, { cache: "no-cache" }) : e.request)
      .then((r) => { if (r.ok) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copia)); } return r; })
      .catch(() => caches.match(e.request).then((r) => r ?? caches.match("./index.html")))
  );
});

// Notifiche push dal server (funzione invia-notifiche): {title, body, url, tag}
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : "" }; }
  const url = new URL(d.url || "./", self.registration.scope).href;
  // Super notifica (offerte molto sotto il riferimento): resta sullo schermo finché non la tocchi e vibra a lungo
  const extra = d.super ? { requireInteraction: true, renotify: true, silent: false, vibrate: [500, 200, 500, 200, 500, 200, 1000] } : {};
  e.waitUntil(self.registration.showNotification(d.title || "Gestionale PC", {
    body: d.body || "", tag: d.tag || "gestionale", data: { url }, icon: "icona-192.png", badge: "icona-192.png", ...extra,
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = e.notification.data?.url || self.registration.scope;
  e.waitUntil((async () => {
    const finestre = await clients.matchAll({ type: "window", includeUncontrolled: true });
    // Link esterni (es. asta eBay): scheda nuova, la finestra del gestionale resta com'è
    if (!url.startsWith(self.registration.scope)) return clients.openWindow(url);
    const aperta = finestre.find((c) => c.url.startsWith(self.registration.scope));
    if (aperta) { await aperta.focus(); return aperta.navigate(url).catch(() => {}); }
    return clients.openWindow(url);
  })());
});

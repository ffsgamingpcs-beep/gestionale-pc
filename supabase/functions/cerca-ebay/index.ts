// Edge Function Supabase: ricerca eBay completa su richiesta, dal pulsante "Cerca su eBay ora" del gestionale
// (pagina Cerca su Subito, FB, Vinted). Legge più pagine dell'usato a prezzo fisso con l'API ufficiale (niente browser),
// applica gli stessi filtri del giro ogni 10 minuti (corrisponde, ricambi, varianti, bundle), salva i nuovi
// (sopra prezzo_max = "Da trattare"), aggiorna il prezzo dei salvati in stato 'nuovo' e scarta quelli non più disponibili.
// Interessante, comprato e contattati (contattato_il) non si scartano. Accesso: utente loggato presente in utenti_autorizzati (o codice del cron).
// Corpo: { ricerca_id, min?, max?, parole?: string[], escludi?: string[] }
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  type Bundle, chiaveTitolo, daEbay, escluso, type Impostazioni, fuoriEuropa, perRicambi, type Ricerca, riconosciBundle, sogliaScarto, troppoVecchio, valuta, varianteGiusta,
} from "../_shared/filtri.ts";
import { corrisponde } from "../ricevi-email/estrai.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const risposta = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// tetti per stare larghi nel limite di ~5000 chiamate eBay al giorno (il giro automatico ne usa la maggior parte)
const MAX_PAROLE = 5;
const MAX_PAGINE = 5; // da 200 annunci
const MAX_GRUPPI = 20; // inserzioni con varianti lette
const MAX_VERIFICHE = 40; // salvati non ritrovati, riletti uno per uno

const COMPONENTI_EXTRA = ["alimentatore", "dissipatore", "cavo", "staffa", "caricabatterie", "waterblock", "chip"];

async function tokenEbay(): Promise<string> {
  const cred = btoa(`${Deno.env.get("EBAY_CLIENT_ID")}:${Deno.env.get("EBAY_CLIENT_SECRET")}`);
  const r = await fetch("https://api.ebay.com/identity/v1/oauth2/token", {
    method: "POST",
    headers: { Authorization: `Basic ${cred}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", scope: "https://api.ebay.com/oauth/api_scope" }),
  });
  if (!r.ok) throw new Error(`token eBay: ${r.status}`);
  return (await r.json()).access_token;
}
const intestazioni = (token: string) => ({
  Authorization: `Bearer ${token}`,
  "X-EBAY-C-MARKETPLACE-ID": "EBAY_IT",
  "X-EBAY-C-ENDUSERCTX": "contextualLocation=country=IT",
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  // anche con il codice del cron (segreti_interni), per le prove lato server
  const { data: seg } = await db.from("segreti_interni").select("valore").eq("nome", "cron").maybeSingle();
  if (!(seg && req.headers.get("x-cron-secret") === seg.valore)) {
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer /, "");
    const utente = jwt ? (await db.auth.getUser(jwt)).data.user : null;
    if (!utente) return risposta({ errore: "non autorizzato" }, 401);
    const { data: ok } = await db.from("utenti_autorizzati").select("user_id").eq("user_id", utente.id).maybeSingle();
    if (!ok) return risposta({ errore: "utente non autorizzato" }, 403);
  }

  const corpo = await req.json().catch(() => ({}));
  const ricercaId = Number(corpo?.ricerca_id);
  if (!ricercaId) return risposta({ errore: "manca ricerca_id" }, 400);
  const { data: r } = await db.from("ricerche").select("*").eq("id", ricercaId).maybeSingle();
  if (!r) return risposta({ errore: "ricerca non trovata" }, 404);
  const { data: imp } = await db.from("impostazioni").select("*").eq("id", 1).single();
  const { data: attive } = await db.from("ricerche").select("*").eq("attiva", true);
  const tutte = (attive ?? []) as Ricerca[];
  const impT = imp as Impostazioni & { cerca_sopra_rif_pct?: number };
  const impB: Impostazioni = { ...impT, parole_escluse_globali: (impT.parole_escluse_globali ?? []).filter((w) => !COMPONENTI_EXTRA.includes(w)) };

  const rif = Number(r.prezzo_rif);
  const limite = Math.max(Number(r.prezzo_max), Math.round(rif * (1 + Number(impT.cerca_sopra_rif_pct ?? 0) / 100)));
  const num = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
  const max = num(corpo?.max) ?? limite;
  const min = num(corpo?.min) ?? Math.round(rif * sogliaScarto(r as Ricerca));
  const parole: string[] = (Array.isArray(corpo?.parole) ? corpo.parole : [r.query])
    .map((p: unknown) => String(p ?? "").trim().toLowerCase()).filter(Boolean).slice(0, MAX_PAROLE);
  if (!parole.length) parole.push(r.query);
  const escludi = [...(r.escludi ?? []), ...(Array.isArray(corpo?.escludi) ? corpo.escludi.map(String) : [])];
  // un minimo scelto a mano vale anche come limite di scarto
  const rr: Ricerca = { ...(r as Ricerca), escludi, prezzo_max: max, ...(num(corpo?.min) !== null && rif > 0 ? { scarta_sotto_pct: (min / rif) * 100 } : {}) };

  if (!Deno.env.get("EBAY_CLIENT_ID")) return risposta({ errore: "chiavi eBay non configurate" }, 503);
  let token: string;
  try { token = await tokenEbay(); } catch (e) { return risposta({ errore: String(e) }, 502); }
  let chiamate = 1;
  const errori: string[] = [];
  let trovati = 0;
  const visti = new Set<string>(); // id eBay visti nella ricerca (anche scartati dai filtri)
  // deno-lint-ignore no-explicit-any
  const gruppi = new Map<string, any[] | null>();
  const candidati: { riga: Record<string, unknown>; venditore: string }[] = [];
  // deno-lint-ignore no-explicit-any
  const proposte = (it: any) => ((it.buyingOptions ?? []) as string[]).includes("BEST_OFFER");
  // età massima (impostazioni.annunci_eta_max_giorni): i nuovi più vecchi non si salvano; le date completano i salvati
  const maxGiorni = Number((imp as Record<string, unknown>).annunci_eta_max_giorni ?? 60);
  const date = new Map<string, string>();
  let vecchi = 0;

  for (const q of parole) {
    for (let pagina = 0; pagina < MAX_PAGINE; pagina++) {
      const url = new URL("https://api.ebay.com/buy/browse/v1/item_summary/search");
      url.search = new URLSearchParams({
        q,
        filter: [`price:[${min}..${max}]`, "priceCurrency:EUR", "conditions:{USED}", "buyingOptions:{FIXED_PRICE|BEST_OFFER}", "deliveryCountry:IT"].join(","),
        sort: "newlyListed", limit: "200", offset: String(pagina * 200),
      }).toString();
      chiamate++;
      const res = await fetch(url, { headers: intestazioni(token) });
      if (!res.ok) { errori.push(`ricerca '${q}': ${res.status}`); break; }
      const dati = await res.json();
      const items = dati.itemSummaries ?? [];
      for (const grezzo of items) {
        visti.add(String(grezzo.itemId));
        if (perRicambi(grezzo) || fuoriEuropa(grezzo) || !corrisponde(grezzo.title ?? "", q)) continue;
        trovati++;
        // inserzioni con varianti: si legge il gruppo e si tiene la variante giusta
        let it = grezzo;
        const [, gruppo, variante] = String(grezzo.itemId ?? "").split("|");
        const href: string | undefined = grezzo.itemGroupHref ??
          (variante && variante !== "0" ? `https://api.ebay.com/buy/browse/v1/item/get_items_by_item_group?item_group_id=${gruppo}` : undefined);
        if (href) {
          if (!gruppi.has(href)) {
            if (gruppi.size >= MAX_GRUPPI) continue;
            chiamate++;
            const rg = await fetch(href, { headers: intestazioni(token) });
            gruppi.set(href, rg.ok ? ((await rg.json()).items ?? []) : null);
          }
          const varianti = gruppi.get(href);
          const v = varianti ? varianteGiusta(varianti.filter((x) => !perRicambi(x)), q) : null;
          if (!v) continue;
          it = { ...v, title: v.title ?? grezzo.title };
          visti.add(String(v.itemId));
        }
        const a = daEbay(it);
        if (a.pubblicato_il) date.set(a.id_esterno, a.pubblicato_il);
        if (troppoVecchio(a, maxGiorni)) { vecchi++; continue; }
        const venditore = String(grezzo.seller?.username ?? ""); // solo in memoria, per i duplicati
        const b: Bundle | null = riconosciBundle(a.titolo, tutte, impB);
        if (b) {
          if (escluso(a.titolo, { escludi: [] } as unknown as Ricerca, impB)) continue;
          const totale = Math.round((a.prezzo + (a.spedizione ?? 0)) * 100) / 100;
          if (b.affidabile && totale >= b.rif_somma) continue;
          candidati.push({
            riga: {
              ...a, totale, ricerca_id: b.pezzi[0].ricerca_id, accetta_proposte: proposte(it),
              sconto_pct: b.affidabile && b.rif_somma > 0 ? Math.round((1 - totale / b.rif_somma) * 1000) / 10 : null,
              bundle: true, bundle_pezzi: b.pezzi, bundle_rif_somma: b.rif_somma, bundle_affidabile: b.affidabile,
            },
            venditore,
          });
          continue;
        }
        const val = valuta(a, rr, impT);
        // "Da trattare" (sopra il prezzo massimo) solo se accetta proposte: richiesta di Francesco 24/12
        if (val && val.totale > Number(r.prezzo_max) && !proposte(it)) continue;
        if (val) candidati.push({ riga: { ...a, ...val, ricerca_id: ricercaId, accetta_proposte: proposte(it) }, venditore });
      }
      if (items.length < 200 || (pagina + 1) * 200 >= Number(dati.total ?? 0)) break;
    }
  }

  // duplicati nello stesso giro: stesso venditore e stesso titolo, si tiene il più conveniente
  const tot = (x: Record<string, unknown>) => Number(x.totale ?? Infinity);
  const migliori = new Map<string, Record<string, unknown>>();
  for (const c of candidati) {
    const k = c.venditore ? `${c.venditore}|${chiaveTitolo(String(c.riga.titolo))}` : `id|${c.riga.id_esterno}`;
    const prima = migliori.get(k);
    if (!prima || tot(c.riga) < tot(prima)) migliori.set(k, c.riga);
  }
  const perId = new Map<string, Record<string, unknown>>();
  for (const x of migliori.values()) perId.set(String(x.id_esterno), x);

  // annunci già salvati di questa ricerca, a prezzo fisso e mai guardati: si aggiornano o si scartano
  const { data: salvati } = await db.from("annunci")
    .select("id_esterno, prezzo, spedizione, totale, contattato_il")
    .eq("fonte", "ebay").eq("ricerca_id", ricercaId).eq("stato", "nuovo").eq("bundle", false).neq("tipo", "asta");
  const giaSalvati = new Set((salvati ?? []).map((s: { id_esterno: string }) => s.id_esterno));
  let aggiornati = 0, nonDisponibili = 0, verifiche = 0;
  const sconto = (t: number) => (rif > 0 ? Math.round((1 - t / rif) * 1000) / 10 : 0);
  for (const s of (salvati ?? []) as { id_esterno: string; totale: number; contattato_il: string | null }[]) {
    const trovato = perId.get(s.id_esterno);
    if (trovato) {
      if (Number(trovato.totale) !== Number(s.totale)) {
        await db.from("annunci").update({ prezzo: trovato.prezzo, spedizione: trovato.spedizione, totale: trovato.totale, sconto_pct: trovato.sconto_pct })
          .eq("fonte", "ebay").eq("id_esterno", s.id_esterno).eq("stato", "nuovo");
        aggiornati++;
      }
      continue;
    }
    // visto ma fuori filtro, tetto raggiunto, o venditore già contattato (non si scarta mai in automatico)
    if (visti.has(s.id_esterno) || verifiche >= MAX_VERIFICHE || s.contattato_il != null) continue;
    verifiche++;
    chiamate++;
    const res = await fetch(`https://api.ebay.com/buy/browse/v1/item/${encodeURIComponent(s.id_esterno)}`, { headers: intestazioni(token) });
    if (res.status === 404) {
      await db.from("annunci").update({ stato: "scartato" }).eq("fonte", "ebay").eq("id_esterno", s.id_esterno).eq("stato", "nuovo");
      nonDisponibili++;
      continue;
    }
    if (!res.ok) { errori.push(`verifica: ${res.status}`); continue; }
    const it = await res.json();
    const esaurito = ((it.estimatedAvailabilities ?? []) as { estimatedAvailabilityStatus?: string }[])
      .some((e) => e.estimatedAvailabilityStatus === "OUT_OF_STOCK");
    if (esaurito) {
      await db.from("annunci").update({ stato: "scartato" }).eq("fonte", "ebay").eq("id_esterno", s.id_esterno).eq("stato", "nuovo");
      nonDisponibili++;
      continue;
    }
    const a = daEbay(it);
    if (a.pubblicato_il) date.set(s.id_esterno, a.pubblicato_il);
    const t = Math.round((a.prezzo + (a.spedizione ?? 0)) * 100) / 100;
    if (t !== Number(s.totale)) {
      await db.from("annunci").update({ prezzo: a.prezzo, spedizione: a.spedizione, totale: t, sconto_pct: sconto(t) })
        .eq("fonte", "ebay").eq("id_esterno", s.id_esterno).eq("stato", "nuovo");
      aggiornati++;
    }
  }

  // nuovi: già segnati come notificati, Francesco li sta guardando nella pagina (niente notifica push)
  const vuoto = { bundle: false, bundle_pezzi: null, bundle_rif_somma: null, bundle_affidabile: false, accetta_proposte: false, notificato: true };
  const righe = [...perId.values()].filter((x) => !giaSalvati.has(String(x.id_esterno))).map((x) => ({ ...vuoto, ...x, notificato: true }));
  let nuovi = 0;
  for (let i = 0; i < righe.length; i += 200) {
    const { data, error } = await db.from("annunci")
      .upsert(righe.slice(i, i + 200), { onConflict: "fonte,id_esterno", ignoreDuplicates: true }).select("id_esterno");
    if (error) errori.push(error.message);
    else nuovi += data?.length ?? 0;
  }
  // annunci già salvati senza data di pubblicazione: la si scrive ora
  const ids = [...date.keys()];
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await db.from("annunci").select("id_esterno").eq("fonte", "ebay").is("pubblicato_il", null).in("id_esterno", ids.slice(i, i + 100));
    for (const x of (data ?? []) as { id_esterno: string }[]) {
      await db.from("annunci").update({ pubblicato_il: date.get(x.id_esterno) }).eq("fonte", "ebay").eq("id_esterno", x.id_esterno);
    }
  }
  return risposta({ trovati, troppo_vecchi: vecchi, nuovi, aggiornati, non_disponibili: nonDisponibili, chiamate, errori, min, max, parole });
});

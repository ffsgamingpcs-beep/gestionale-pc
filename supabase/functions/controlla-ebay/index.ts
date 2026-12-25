// Edge Function Supabase: cerca le offerte su eBay.it per ogni ricerca attiva
// e salva le nuove nella tabella "annunci". Lanciata ogni 10 minuti da pg_cron.
//
// Chiamata solo da pg_cron con l'header x-cron-secret.
// Segreti richiesti (supabase secrets set ...): EBAY_CLIENT_ID, EBAY_CLIENT_SECRET.
// SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY sono forniti da Supabase.
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  type Bundle, chiaveTitolo, daEbay, escluso, type Impostazioni, fuoriEuropa, perRicambi, type Ricerca, riconosciBundle, troppoVecchio, valuta, varianteGiusta,
} from "../_shared/filtri.ts";
import { corrisponde } from "../ricevi-email/estrai.ts";

const EBAY_TOKEN_URL = "https://api.ebay.com/identity/v1/oauth2/token";
const EBAY_SEARCH_URL = "https://api.ebay.com/buy/browse/v1/item_summary/search";

async function tokenEbay(): Promise<string> {
  const cred = btoa(`${Deno.env.get("EBAY_CLIENT_ID")}:${Deno.env.get("EBAY_CLIENT_SECRET")}`);
  const r = await fetch(EBAY_TOKEN_URL, {
    method: "POST",
    headers: { Authorization: `Basic ${cred}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", scope: "https://api.ebay.com/oauth/api_scope" }),
  });
  if (!r.ok) throw new Error(`token eBay: ${r.status} ${await r.text()}`);
  return (await r.json()).access_token;
}

const intestazioni = (token: string) => ({
  Authorization: `Bearer ${token}`,
  "X-EBAY-C-MARKETPLACE-ID": "EBAY_IT",
  "X-EBAY-C-ENDUSERCTX": "contextualLocation=country=IT",
});

/** aste=false: compralo subito e proposta d'acquisto, dai più nuovi.
 *  aste=true: solo aste, da quella che finisce prima (giro separato, così non si rubano i 50 posti). */
async function cercaEbay(token: string, r: Ricerca, aste: boolean, limite: number) {
  const filtri = [
    `price:[..${aste ? r.prezzo_max : limite}]`, "priceCurrency:EUR", "conditions:{USED}",
    `buyingOptions:{${aste ? "AUCTION" : "FIXED_PRICE|BEST_OFFER"}}`, "deliveryCountry:IT",
  ];
  const url = new URL(EBAY_SEARCH_URL);
  url.search = new URLSearchParams({
    q: r.query, filter: filtri.join(","), sort: aste ? "endingSoonest" : "newlyListed", limit: "50",
  }).toString();
  const res = await fetch(url, { headers: intestazioni(token) });
  if (!res.ok) throw new Error(`ricerca '${r.nome}'${aste ? " (aste)" : ""}: ${res.status}`);
  // niente pezzi "per ricambi o non funzionanti"; i dati grezzi servono per le varianti
  return ((await res.json()).itemSummaries ?? []).filter((it: unknown) => !perRicambi(it) && !fuoriEuropa(it));
}

// Inserzioni con varianti (es. SSD 1/2/4 TB): la ricerca mostra il prezzo della più economica,
// quindi si leggono le varianti (una chiamata per gruppo, con un tetto per giro) e si tiene quella giusta.
const MAX_GRUPPI_PER_GIRO = 20;
const nuoviVisti: { gruppo: string }[] = []; // "gruppo|ricerca" valutati in questo giro
// deno-lint-ignore no-explicit-any
async function varianteDaGruppo(token: string, it: any, r: Ricerca, cache: Map<string, any[] | null>, visti: Set<string>): Promise<any | null> {
  // id "v1|<inserzione>|<variante>": una variante diversa da 0 vuol dire inserzione con varianti
  const [, gruppo, variante] = String(it.itemId ?? "").split("|");
  const href: string | undefined = it.itemGroupHref ??
    (variante && variante !== "0" ? `https://api.ebay.com/buy/browse/v1/item/get_items_by_item_group?item_group_id=${gruppo}` : undefined);
  if (!href) return it;
  // letto nelle ultime 24 ore: la variante giusta, se c'era, è già tra le offerte
  const chiave = `${gruppo}|${r.id}`;
  if (visti.has(chiave)) return null;
  if (!cache.has(href)) {
    if (cache.size >= MAX_GRUPPI_PER_GIRO) return null; // nel dubbio si scarta: lo riprova il giro dopo
    const res = await fetch(href, { headers: intestazioni(token) });
    cache.set(href, res.ok ? ((await res.json()).items ?? []) : null);
  }
  const varianti = cache.get(href);
  if (!varianti) return null;
  nuoviVisti.push({ gruppo: chiave });
  const v = varianteGiusta(varianti.filter((x) => !perRicambi(x)), r.query);
  return v ? { ...v, title: v.title ?? it.title } : null;
}

/** Rilegge da eBay le aste già salvate e ancora aperte: offerta attuale, numero di offerte, scadenza.
 *  tutte=false: solo quelle che finiscono entro un'ora (per stare nel limite giornaliero di chiamate eBay). */
// deno-lint-ignore no-explicit-any
async function aggiornaAste(
  db: any, token: string, ricerche: Ricerca[], tutteRicerche: Ricerca[], imp: Impostazioni, tutte: boolean, soloSalvate: boolean, errori: string[],
) {
  const adesso = new Date().toISOString();
  const traUnOra = new Date(Date.now() + 3600_000).toISOString();
  // aste finite e mai guardate: via dalla lista (quelle segnate interessante/comprato o contattate restano)
  await db.from("annunci").delete().eq("fonte", "ebay").eq("tipo", "asta").eq("stato", "nuovo").is("contattato_il", null).lt("scade_il", adesso);
  let q = db.from("annunci").select("id_esterno, ricerca_id, stato, contattato_il").eq("fonte", "ebay").eq("tipo", "asta");
  q = soloSalvate ? q.or("stato.eq.interessante,and(stato.eq.nuovo,contattato_il.not.is.null)") : q.in("stato", ["nuovo", "interessante"]);
  q = tutte ? q.or(`scade_il.is.null,scade_il.gte.${adesso}`) : q.gte("scade_il", adesso).lte("scade_il", traUnOra);
  const { data: aperte } = await q;
  const perId = new Map(ricerche.map((r) => [r.id, r]));
  // le aste salvate (interessante) si aggiornano fino alla fine anche se il componente è spento o in pausa:
  // servono per gli avvisi di scadenza
  const perIdTutte = new Map(tutteRicerche.map((r) => [r.id, r]));
  for (const salvata of aperte ?? []) {
    // contattata dal gestionale (contattato_il) = come interessante: mai cancellata in automatico
    const protetta = salvata.stato === "interessante" || salvata.contattato_il != null;
    const r = perId.get(salvata.ricerca_id) ?? (protetta ? perIdTutte.get(salvata.ricerca_id) : undefined);
    if (!r) continue;
    const res = await fetch(`https://api.ebay.com/buy/browse/v1/item/${encodeURIComponent(salvata.id_esterno)}`, { headers: intestazioni(token) });
    if (res.status === 404) {
      // inserzione chiusa o rimossa
      if (!protetta) await db.from("annunci").delete().eq("fonte", "ebay").eq("id_esterno", salvata.id_esterno);
      continue;
    }
    if (!res.ok) { errori.push(`aggiorna asta: ${res.status}`); continue; }
    const it = await res.json();
    const a = daEbay(it);
    if ((perRicambi(it) || fuoriEuropa(it) || !valuta(a, r, imp)) && !protetta) {
      // l'offerta ha superato il tuo prezzo massimo
      await db.from("annunci").delete().eq("fonte", "ebay").eq("id_esterno", salvata.id_esterno);
      continue;
    }
    const totale = a.prezzo + (a.spedizione ?? 0);
    const sconto = Number(r.prezzo_rif) > 0 ? Math.round((1 - totale / Number(r.prezzo_rif)) * 1000) / 10 : 0;
    await db.from("annunci").update({
      prezzo: a.prezzo, spedizione: a.spedizione, totale: Math.round(totale * 100) / 100, sconto_pct: sconto,
      num_offerte: a.num_offerte, scade_il: a.scade_il ?? undefined, pubblicato_il: a.pubblicato_il ?? undefined,
    }).eq("fonte", "ebay").eq("id_esterno", salvata.id_esterno);
  }
}

// ---------------------------------------------------------------------------
// Bundle e duplicati

// Ricerche eBay dedicate ai bundle: processore insieme a scheda madre (il prezzo massimo del singolo pezzo li scarterebbe)
const QUERY_BUNDLE = [
  "(ryzen, intel, i5, i7, i9) (b450, b550, a520, x570, b650, a620, x670, b660, b760, z690, z790, am4, am5, lga1700, scheda madre, motherboard)",
  "(bundle, combo, kit) (ryzen, intel) (ddr4, ddr5, ram)",
];
// parole che nelle offerte del singolo pezzo escludono un accessorio, ma in un bundle sono solo un pezzo in più
const COMPONENTI_EXTRA = ["alimentatore", "dissipatore", "cavo", "staffa", "caricabatterie", "waterblock", "chip"];
const perBundle = (imp: Impostazioni): Impostazioni =>
  ({ ...imp, parole_escluse_globali: (imp.parole_escluse_globali ?? []).filter((w) => !COMPONENTI_EXTRA.includes(w)) });

async function cercaBundle(token: string, q: string) {
  const filtri = [
    "price:[50..1500]", "priceCurrency:EUR", "conditions:{USED}", "buyingOptions:{FIXED_PRICE|BEST_OFFER}", "deliveryCountry:IT",
  ];
  const url = new URL(EBAY_SEARCH_URL);
  url.search = new URLSearchParams({ q, filter: filtri.join(","), sort: "newlyListed", limit: "100" }).toString();
  const res = await fetch(url, { headers: intestazioni(token) });
  if (!res.ok) throw new Error(`ricerca bundle: ${res.status}`);
  return ((await res.json()).itemSummaries ?? []).filter((it: unknown) => !perRicambi(it) && !fuoriEuropa(it));
}

/** Riga di un bundle. Con tutti i pezzi riconosciuti (affidabile) si tiene solo se costa meno della somma dei riferimenti
 *  e si calcola lo sconto; altrimenti si mostra senza sconto, invece di indovinare. Pezzi rotti, ricambi ecc. restano fuori. */
function rigaBundle(a: ReturnType<typeof daEbay>, b: Bundle, impB: Impostazioni): Record<string, unknown> | null {
  if (escluso(a.titolo, { escludi: [] } as unknown as Ricerca, impB)) return null;
  const totale = Math.round((a.prezzo + (a.spedizione ?? 0)) * 100) / 100;
  if (b.affidabile && totale >= b.rif_somma) return null;
  return {
    ...a, totale, ricerca_id: b.pezzi[0].ricerca_id,
    sconto_pct: b.affidabile && b.rif_somma > 0 ? Math.round((1 - totale / b.rif_somma) * 1000) / 10 : null,
    bundle: true, bundle_pezzi: b.pezzi, bundle_rif_somma: b.rif_somma, bundle_affidabile: b.affidabile,
  };
}

type Candidato = { riga: Record<string, unknown>; venditore: string };

/** Blocca i duplicati.
 *  1. Nello stesso giro: stesso venditore con lo stesso titolo (es. un annuncio per ogni pezzo uguale): si tiene il più conveniente.
 *  2. Contro gli annunci già salvati (il venditore non è salvato): stesso titolo, stessa città, stesso tipo e stessa ricerca,
 *     prezzo entro il 15%. È un annuncio ripubblicato: si tiene il più conveniente; quelli segnati interessante o comprato non si toccano. */
// deno-lint-ignore no-explicit-any
async function togliDuplicati(db: any, candidati: Candidato[]): Promise<Record<string, unknown>[]> {
  const tot = (r: Record<string, unknown>) => Number(r.totale ?? Infinity);
  const perId = new Map<string, Candidato>();
  for (const c of candidati) if (!perId.has(String(c.riga.id_esterno))) perId.set(String(c.riga.id_esterno), c);
  const migliori = new Map<string, Candidato>();
  for (const c of perId.values()) {
    const k = c.venditore
      ? `${c.venditore}|${chiaveTitolo(String(c.riga.titolo))}|${c.riga.tipo}`
      : `id|${c.riga.id_esterno}`;
    const prima = migliori.get(k);
    if (!prima || tot(c.riga) < tot(prima.riga)) migliori.set(k, c);
  }
  const righe = [...migliori.values()].map((c) => c.riga);

  const da = new Date(Date.now() - 90 * 86400_000).toISOString();
  const { data: salvati } = await db.from("annunci")
    .select("id_esterno, titolo, luogo, tipo, ricerca_id, bundle, totale, stato, contattato_il")
    .eq("fonte", "ebay").in("stato", ["nuovo", "interessante", "comprato"]).gte("trovato_il", da);
  const chiave = (r: Record<string, unknown>) =>
    `${chiaveTitolo(String(r.titolo))}|${r.luogo}|${r.tipo}|${r.bundle ? "bundle" : r.ricerca_id}`;
  const giaSalvati = new Set((salvati ?? []).map((s: { id_esterno: string }) => s.id_esterno));
  const perChiave = new Map<string, Record<string, unknown>[]>();
  for (const s of salvati ?? []) {
    if (!String(s.luogo ?? "").includes(",")) continue; // senza città non si confronta
    perChiave.set(chiave(s), [...(perChiave.get(chiave(s)) ?? []), s]);
  }
  const tenute: Record<string, unknown>[] = [];
  for (const r of righe) {
    if (giaSalvati.has(String(r.id_esterno))) { tenute.push(r); continue; } // l'upsert lo ignora comunque
    const simili = (perChiave.get(chiave(r)) ?? []).filter((s) => {
      const a = tot(s), b = tot(r);
      return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 0.15 * Math.max(a, b);
    });
    if (!simili.length) { tenute.push(r); continue; }
    // c'è già, uguale o più conveniente; o il vecchio è guardato/contattato e non si tocca
    if (simili.some((s) => s.stato !== "nuovo" || s.contattato_il != null || tot(s) <= tot(r))) continue;
    // il ripubblicato costa meno: si tiene il nuovo e si scarta il vecchio (solo se mai guardato)
    for (const s of simili) {
      await db.from("annunci").update({ stato: "scartato" }).eq("fonte", "ebay").eq("id_esterno", s.id_esterno).eq("stato", "nuovo").is("contattato_il", null);
    }
    tenute.push(r);
  }
  return tenute;
}

/** Annunci già salvati senza data di pubblicazione: la si scrive appena eBay li ripropone. */
// deno-lint-ignore no-explicit-any
async function completaDate(db: any, date: Map<string, string>) {
  const ids = [...date.keys()];
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await db.from("annunci").select("id_esterno").eq("fonte", "ebay").is("pubblicato_il", null).in("id_esterno", ids.slice(i, i + 100));
    for (const r of (data ?? []) as { id_esterno: string }[]) {
      await db.from("annunci").update({ pubblicato_il: date.get(r.id_esterno) }).eq("fonte", "ebay").eq("id_esterno", r.id_esterno);
    }
  }
}

Deno.serve(async (req) => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  // Solo pg_cron conosce questo codice (tabella "segreti_interni", leggibile solo lato server)
  const { data: seg } = await db.from("segreti_interni").select("valore").eq("nome", "cron").single();
  if (!seg || req.headers.get("x-cron-secret") !== seg.valore) return new Response("non autorizzato", { status: 401 });
  const { data: imp, error: e1 } = await db.from("impostazioni").select("*").eq("id", 1).single();
  // solo i componenti per cui Francesco vuole offerte eBay (interruttore nella pagina Offerte);
  // le aste salvate (interessante) di una ricerca spenta si aggiornano lo stesso, vedi aggiornaAste
  const { data: ricerche, error: e2 } = await db.from("ricerche").select("*").eq("attiva", true).eq("ebay_attivo", true);
  if (e1 || e2) return new Response(JSON.stringify({ errore: (e1 ?? e2)!.message }), { status: 500 });

  if (!Deno.env.get("EBAY_CLIENT_ID") || !Deno.env.get("EBAY_CLIENT_SECRET")) {
    return new Response(JSON.stringify({ errore: "chiavi eBay non ancora configurate" }), { status: 503 });
  }
  let token: string;
  try {
    token = await tokenEbay();
  } catch (e) {
    return new Response(JSON.stringify({ errore: "chiavi eBay rifiutate", dettaglio: String(e) }), { status: 502 });
  }
  let nuovi = 0;
  const errori: string[] = [];
  // eBay concede circa 5000 chiamate al giorno: le aste si cercano e si rileggono tutte una volta l'ora
  // (o quando lo chiedi con ?aste=1), quelle che finiscono entro un'ora a ogni giro
  // Limite eBay 5000 chiamate/giorno (Browse): con 38 ricerche (24/12) non si può cercare tutto ogni 10 minuti.
  // Ogni giro cerca metà delle ricerche (id pari / dispari, a turno): ogni componente ogni 20 minuti.
  // Giro aste (ricerca aste, rilettura di tutte le aste aperte, bundle) ogni 2 ore; le aste che scadono entro 1 ora
  // si rileggono comunque a ogni giro. ?aste=1 forza il giro aste, ?tutte=1 cerca tutte le ricerche.
  const ora = new Date();
  const parametri = new URL(req.url).searchParams;
  const giroAste = (ora.getUTCMinutes() < 10 && ora.getUTCHours() % 2 === 0) || parametri.get("aste") === "1";
  const turno = Math.floor(ora.getUTCMinutes() / 10) % 2;
  const daCercare = parametri.get("tutte") === "1" ? (ricerche as Ricerca[]) : (ricerche as Ricerca[]).filter((r) => r.id % 2 === turno);
  const includiAste = (imp as Impostazioni).includi_aste;
  const giri = includiAste && giroAste ? [false, true] : [false];
  // con le aste spente si aggiornano comunque quelle salvate da Francesco
  const { data: tutteRic } = await db.from("ricerche").select("*");
  await aggiornaAste(db, token, ricerche as Ricerca[], (tutteRic ?? []) as Ricerca[], imp as Impostazioni, giroAste, !includiAste, errori);
  // deno-lint-ignore no-explicit-any
  const gruppi = new Map<string, any[] | null>();
  const ieri = new Date(Date.now() - 24 * 3600_000).toISOString();
  await db.from("ebay_gruppi_visti").delete().lt("visto_il", ieri);
  const { data: giaVisti } = await db.from("ebay_gruppi_visti").select("gruppo");
  nuoviVisti.length = 0; // la funzione può restare calda tra un giro e l'altro
  const visti = new Set<string>((giaVisti ?? []).map((g: { gruppo: string }) => g.gruppo));

  // per riconoscere i pezzi di un bundle servono tutte le ricerche attive, anche quelle con eBay spento
  const { data: attive } = await db.from("ricerche").select("*").eq("attiva", true);
  const tutte = (attive ?? []) as Ricerca[];
  const impB = perBundle(imp as Impostazioni);
  // "Da trattare" (scelta di Francesco): a prezzo fisso si salvano anche gli annunci sopra il massimo consigliato,
  // fino al riferimento + impostazioni.cerca_sopra_rif_pct (lo stesso limite della pagina Cerca su Subito/FB/Vinted).
  // Il gestionale li mostra come "Da trattare · proponi il massimo"; niente notifiche push e niente aste.
  const sopraRif = Number((imp as Record<string, unknown>).cerca_sopra_rif_pct ?? 0);
  const limiteTrattare = (r: Ricerca) => Math.max(Number(r.prezzo_max), Math.round(Number(r.prezzo_rif) * (1 + sopraRif / 100)));
  // deno-lint-ignore no-explicit-any
  const proposte = (it: any) => ((it.buyingOptions ?? []) as string[]).includes("BEST_OFFER");
  // età massima (Francesco, 23/12): i nuovi annunci a prezzo fisso pubblicati da più di N giorni non si salvano
  const maxGiorni = Number((imp as Record<string, unknown>).annunci_eta_max_giorni ?? 60);
  const date = new Map<string, string>(); // data di pubblicazione di tutto ciò che si vede, per completare i salvati

  // il venditore serve solo qui, per i duplicati: non si salva
  const candidati: Candidato[] = [];
  for (const r of daCercare) for (const aste of giri) {
    try {
      for (const grezzo of await cercaEbay(token, r, aste, limiteTrattare(r))) {
        // eBay cerca in modo largo (es. "3080" in un giocattolo): il titolo deve contenere tutte le parole della ricerca
        if (!corrisponde(grezzo.title ?? "", r.query)) continue;
        const it = await varianteDaGruppo(token, grezzo, r, gruppi, visti);
        if (!it) continue;
        const a = daEbay(it);
        if (a.pubblicato_il) date.set(a.id_esterno, a.pubblicato_il);
        if (troppoVecchio(a, maxGiorni)) continue;
        const venditore = String(grezzo.seller?.username ?? "");
        // più componenti nello stesso annuncio: va tra i bundle, non tra le offerte del singolo pezzo
        const b = riconosciBundle(a.titolo, tutte, impB);
        if (b) {
          const riga = rigaBundle(a, b, impB);
          if (riga) candidati.push({ riga: { ...riga, accetta_proposte: proposte(it) }, venditore });
          continue;
        }
        const v = valuta(a, aste ? r : { ...r, prezzo_max: limiteTrattare(r) }, imp as Impostazioni);
        // "Da trattare" (sopra il prezzo massimo) solo se accetta proposte: richiesta di Francesco 24/12
        if (v && !aste && v.totale > Number(r.prezzo_max) && !proposte(it)) continue;
        if (v) candidati.push({ riga: { ...a, ...v, ricerca_id: r.id, accetta_proposte: proposte(it) }, venditore });
      }
    } catch (e) {
      errori.push(String(e));
    }
  }
  // ricerche dedicate ai bundle (CPU + scheda madre...), una volta l'ora insieme alle aste
  if (giroAste) {
    for (const q of QUERY_BUNDLE) {
      try {
        for (const it of await cercaBundle(token, q)) {
          // inserzioni con varianti: non si sa quale combinazione costa quel prezzo, quindi fuori
          if (it.itemGroupHref || !/\|0$/.test(String(it.itemId ?? ""))) continue;
          const a = daEbay(it);
          if (a.pubblicato_il) date.set(a.id_esterno, a.pubblicato_il);
          if (troppoVecchio(a, maxGiorni)) continue;
          const b = riconosciBundle(a.titolo, tutte, impB);
          if (!b || b.pezzi.length < 2) continue;
          const riga = rigaBundle(a, b, impB);
          if (riga) candidati.push({ riga: { ...riga, accetta_proposte: proposte(it) }, venditore: String(it.seller?.username ?? "") });
        }
      } catch (e) {
        errori.push(String(e));
      }
    }
  }

  // stesse colonne per tutte le righe: nell'inserimento multiplo una colonna mancante diventerebbe NULL
  const vuoto = { bundle: false, bundle_pezzi: null, bundle_rif_somma: null, bundle_affidabile: false, accetta_proposte: false };
  const righe = (await togliDuplicati(db, candidati)).map((r) => ({ ...vuoto, ...r }));
  for (let i = 0; i < righe.length; i += 200) {
    // ignoreDuplicates: un annuncio già visto non viene riscritto né rinotificato
    const { data, error } = await db.from("annunci")
      .upsert(righe.slice(i, i + 200), { onConflict: "fonte,id_esterno", ignoreDuplicates: true })
      .select("id_esterno");
    if (error) errori.push(error.message);
    else nuovi += data?.length ?? 0;
  }
  await completaDate(db, date);
  // gruppi letti in questo giro (anche quelli scartati), per ricerca: non si rileggono per 24 ore.
  // Le ricerche diverse dello stesso gruppo nello stesso giro usano la cache in memoria.
  if (nuoviVisti.length) await db.from("ebay_gruppi_visti").upsert(nuoviVisti, { onConflict: "gruppo" });
  // annunci nuovi: le notifiche partono subito, senza aspettare il giro di invia-notifiche (ogni 5 minuti)
  if (nuovi > 0) {
    try {
      await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/invia-notifiche`, {
        method: "POST", headers: { "x-cron-secret": seg.valore, "Content-Type": "application/json" }, body: "{}",
      });
    } catch (e) {
      errori.push(`notifiche: ${String(e).slice(0, 100)}`);
    }
  }
  return new Response(JSON.stringify({ nuovi, gruppi_letti: gruppi.size, errori }), { headers: { "Content-Type": "application/json" } });
});

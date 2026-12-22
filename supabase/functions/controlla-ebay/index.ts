// Edge Function Supabase: cerca le offerte su eBay.it per ogni ricerca attiva
// e salva le nuove nella tabella "annunci". Lanciata ogni 10 minuti da pg_cron.
//
// Chiamata solo da pg_cron con l'header x-cron-secret.
// Segreti richiesti (supabase secrets set ...): EBAY_CLIENT_ID, EBAY_CLIENT_SECRET.
// SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY sono forniti da Supabase.
import { createClient } from "npm:@supabase/supabase-js@2";
import { daEbay, type Impostazioni, perRicambi, type Ricerca, valuta, varianteGiusta } from "../_shared/filtri.ts";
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
async function cercaEbay(token: string, r: Ricerca, aste: boolean) {
  const filtri = [
    `price:[..${r.prezzo_max}]`, "priceCurrency:EUR", "conditions:{USED}",
    `buyingOptions:{${aste ? "AUCTION" : "FIXED_PRICE|BEST_OFFER"}}`, "deliveryCountry:IT",
  ];
  const url = new URL(EBAY_SEARCH_URL);
  url.search = new URLSearchParams({
    q: r.query, filter: filtri.join(","), sort: aste ? "endingSoonest" : "newlyListed", limit: "50",
  }).toString();
  const res = await fetch(url, { headers: intestazioni(token) });
  if (!res.ok) throw new Error(`ricerca '${r.nome}'${aste ? " (aste)" : ""}: ${res.status}`);
  // niente pezzi "per ricambi o non funzionanti"; i dati grezzi servono per le varianti
  return ((await res.json()).itemSummaries ?? []).filter((it: unknown) => !perRicambi(it));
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
async function aggiornaAste(db: any, token: string, ricerche: Ricerca[], imp: Impostazioni, tutte: boolean, errori: string[]) {
  const adesso = new Date().toISOString();
  const traUnOra = new Date(Date.now() + 3600_000).toISOString();
  // aste finite e mai guardate: via dalla lista (quelle segnate interessante/comprato restano)
  await db.from("annunci").delete().eq("fonte", "ebay").eq("tipo", "asta").eq("stato", "nuovo").lt("scade_il", adesso);
  let q = db.from("annunci").select("id_esterno, ricerca_id, stato")
    .eq("fonte", "ebay").eq("tipo", "asta").in("stato", ["nuovo", "interessante"]);
  q = tutte ? q.or(`scade_il.is.null,scade_il.gte.${adesso}`) : q.gte("scade_il", adesso).lte("scade_il", traUnOra);
  const { data: aperte } = await q;
  const perId = new Map(ricerche.map((r) => [r.id, r]));
  for (const salvata of aperte ?? []) {
    const r = perId.get(salvata.ricerca_id);
    if (!r) continue;
    const res = await fetch(`https://api.ebay.com/buy/browse/v1/item/${encodeURIComponent(salvata.id_esterno)}`, { headers: intestazioni(token) });
    if (res.status === 404) {
      // inserzione chiusa o rimossa
      if (salvata.stato === "nuovo") await db.from("annunci").delete().eq("fonte", "ebay").eq("id_esterno", salvata.id_esterno);
      continue;
    }
    if (!res.ok) { errori.push(`aggiorna asta: ${res.status}`); continue; }
    const it = await res.json();
    const a = daEbay(it);
    if ((perRicambi(it) || !valuta(a, r, imp)) && salvata.stato === "nuovo") {
      // l'offerta ha superato il tuo prezzo massimo
      await db.from("annunci").delete().eq("fonte", "ebay").eq("id_esterno", salvata.id_esterno);
      continue;
    }
    const totale = a.prezzo + (a.spedizione ?? 0);
    const sconto = Number(r.prezzo_rif) > 0 ? Math.round((1 - totale / Number(r.prezzo_rif)) * 1000) / 10 : 0;
    await db.from("annunci").update({
      prezzo: a.prezzo, spedizione: a.spedizione, totale: Math.round(totale * 100) / 100, sconto_pct: sconto,
      num_offerte: a.num_offerte, scade_il: a.scade_il ?? undefined,
    }).eq("fonte", "ebay").eq("id_esterno", salvata.id_esterno);
  }
}

Deno.serve(async (req) => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  // Solo pg_cron conosce questo codice (tabella "segreti_interni", leggibile solo lato server)
  const { data: seg } = await db.from("segreti_interni").select("valore").eq("nome", "cron").single();
  if (!seg || req.headers.get("x-cron-secret") !== seg.valore) return new Response("non autorizzato", { status: 401 });
  const { data: imp, error: e1 } = await db.from("impostazioni").select("*").eq("id", 1).single();
  // solo i componenti per cui Francesco vuole offerte eBay (interruttore nella pagina Offerte);
  // le aste già salvate di una ricerca spenta non si toccano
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
  const giroAste = new Date().getUTCMinutes() < 10 || new URL(req.url).searchParams.get("aste") === "1";
  const includiAste = (imp as Impostazioni).includi_aste;
  const giri = includiAste && giroAste ? [false, true] : [false];
  if (includiAste) await aggiornaAste(db, token, ricerche as Ricerca[], imp as Impostazioni, giroAste, errori);
  // deno-lint-ignore no-explicit-any
  const gruppi = new Map<string, any[] | null>();
  const ieri = new Date(Date.now() - 24 * 3600_000).toISOString();
  await db.from("ebay_gruppi_visti").delete().lt("visto_il", ieri);
  const { data: giaVisti } = await db.from("ebay_gruppi_visti").select("gruppo");
  nuoviVisti.length = 0; // la funzione può restare calda tra un giro e l'altro
  const visti = new Set<string>((giaVisti ?? []).map((g: { gruppo: string }) => g.gruppo));
  for (const r of ricerche as Ricerca[]) for (const aste of giri) {
    try {
      const righe = [];
      for (const grezzo of await cercaEbay(token, r, aste)) {
        // eBay cerca in modo largo (es. "3080" in un giocattolo): il titolo deve contenere tutte le parole della ricerca
        if (!corrisponde(grezzo.title ?? "", r.query)) continue;
        const it = await varianteDaGruppo(token, grezzo, r, gruppi, visti);
        if (!it) continue;
        const a = daEbay(it);
        const v = valuta(a, r, imp as Impostazioni);
        if (v) righe.push({ ...a, ...v, ricerca_id: r.id });
      }
      if (righe.length) {
        // ignoreDuplicates: un annuncio già visto non viene riscritto né rinotificato
        const { data, error } = await db.from("annunci")
          .upsert(righe, { onConflict: "fonte,id_esterno", ignoreDuplicates: true })
          .select("id_esterno");
        if (error) throw error;
        nuovi += data?.length ?? 0;
      }
    } catch (e) {
      errori.push(String(e));
    }
  }
  // gruppi letti in questo giro (anche quelli scartati), per ricerca: non si rileggono per 24 ore.
  // Le ricerche diverse dello stesso gruppo nello stesso giro usano la cache in memoria.
  if (nuoviVisti.length) await db.from("ebay_gruppi_visti").upsert(nuoviVisti, { onConflict: "gruppo" });
  return new Response(JSON.stringify({ nuovi, gruppi_letti: gruppi.size, errori }), { headers: { "Content-Type": "application/json" } });
});

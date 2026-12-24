// Edge Function Supabase: proposta settimanale dei prezzi di riferimento.
// Per ogni ricerca attiva legge da eBay.it gli annunci USATI ATTIVI (prezzi richiesti, non di vendita:
// i venduti non sono nell'API pubblica), anche quelli sopra il prezzo massimo, e salva in analisi_prezzi
// la mediana e, come proposta, la mediana meno impostazioni.rif_sotto_media_pct (15% scelto da Francesco). Non cambia i riferimenti: li applica Francesco dal gestionale.
//
// Lanciata ogni lunedì da pg_cron (header x-cron-secret) oppure dal gestionale da un utente autenticato.
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  chiaveTitolo, daEbay, escluso, type Impostazioni, medianaPulita, perRicambi, type Ricerca, riconosciBundle,
} from "../_shared/filtri.ts";
import { corrisponde } from "../ricevi-email/estrai.ts";

const MINIMO_ANNUNCI = 5;
// Il gestionale chiama la funzione dal browser (anche aperto come file locale, origine "null"):
// servono le intestazioni CORS su tutte le risposte, errori compresi, e la risposta alla richiesta OPTIONS
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const risposta = (corpo: unknown, status = 200) =>
  new Response(typeof corpo === "string" ? corpo : JSON.stringify(corpo), {
    status, headers: { ...CORS, "Content-Type": typeof corpo === "string" ? "text/plain" : "application/json" },
  });
// Nei prezzi di mercato non devono entrare PC completi o portatili che citano il componente nel titolo
const PAROLE_PC = ["pc", "computer", "desktop", "tower", "workstation", "completo", "fisso", "notebook", "laptop", "portatile"];

async function tokenEbay(): Promise<string> {
  const cred = btoa(`${Deno.env.get("EBAY_CLIENT_ID")}:${Deno.env.get("EBAY_CLIENT_SECRET")}`);
  const r = await fetch("https://api.ebay.com/identity/v1/oauth2/token", {
    method: "POST",
    headers: { Authorization: `Basic ${cred}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", scope: "https://api.ebay.com/oauth/api_scope" }),
  });
  if (!r.ok) throw new Error(`token eBay: ${r.status} ${await r.text()}`);
  return (await r.json()).access_token;
}

/** Prezzi totali (spedizione inclusa) degli usati a prezzo fisso, venduti dall'Italia,
 *  da 0,4 a 2 volte il riferimento attuale (così entrano anche quelli sopra il prezzo massimo). */
type Campione = { prezzi: number[]; vecchi: number; senzaData: number; bundle: number; doppi: number };
async function prezziInVendita(
  token: string, r: Ricerca, imp: Impostazioni, maxGiorni: number, tutte: Ricerca[],
): Promise<Campione> {
  const rif = Number(r.prezzo_rif);
  // per le RAM da portatile "notebook" e "laptop" sono normali nel titolo
  // case e alimentatori hanno quasi sempre "pc", "tower", "desktop" o "fisso" nel titolo: per loro niente esclusioni da PC
  const extra = /\b(case|cabinet|alimentatore|alimentatori|psu)\b/i.test(r.query) ? []
    : /sodimm/i.test(r.query) ? PAROLE_PC.filter((p) => !["notebook", "laptop", "portatile"].includes(p)) : PAROLE_PC;
  const conPc = { ...r, escludi: [...(r.escludi ?? []), ...extra] };
  const filtri = [
    `price:[${Math.floor(rif * 0.4)}..${Math.ceil(rif * 2)}]`, "priceCurrency:EUR", "conditions:{USED}",
    "buyingOptions:{FIXED_PRICE|BEST_OFFER}", "deliveryCountry:IT", "itemLocationCountry:IT",
  ];
  const url = new URL("https://api.ebay.com/buy/browse/v1/item_summary/search");
  url.search = new URLSearchParams({ q: r.query, filter: filtri.join(","), limit: "200" }).toString();
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      "X-EBAY-C-MARKETPLACE-ID": "EBAY_IT",
      "X-EBAY-C-ENDUSERCTX": "contextualLocation=country=IT",
    },
  });
  if (!res.ok) throw new Error(`ricerca '${r.nome}': ${res.status}`);
  // annunci pubblicati da più di maxGiorni: fuori dalla media (chi non vende da mesi chiede troppo).
  // Se eBay non dà la data di pubblicazione l'annuncio resta, e la nota lo dice.
  const limite = Date.now() - maxGiorni * 86400_000;
  let vecchi = 0, senzaData = 0, bundle = 0;
  const tenuti = ((await res.json()).itemSummaries ?? [])
    // i pezzi rotti abbasserebbero le proposte
    .filter((it: unknown) => !perRicambi(it))
    // niente aste, nemmeno quelle con "Compralo subito": passano il filtro FIXED_PRICE ma il prezzo sarebbe l'offerta attuale
    .filter((it: { buyingOptions?: string[] }) => !(it.buyingOptions ?? []).includes("AUCTION"))
    // inserzioni con varianti (1/2/4 TB...): il prezzo mostrato è della più economica, quindi fuori dal campione
    .filter((it: { itemGroupHref?: string; itemId?: string }) => !it.itemGroupHref && /\|0$/.test(it.itemId ?? "|0"))
    .filter((it: { title?: string }) => corrisponde(it.title ?? "", r.query) && !escluso(it.title ?? "", conPc, imp))
    .filter((it: { itemCreationDate?: string }) => {
      const t = Date.parse(it.itemCreationDate ?? "");
      if (Number.isNaN(t)) { senzaData++; return true; }
      if (t < limite) { vecchi++; return false; }
      return true;
    })
    // bundle e lotti (più pezzi nello stesso annuncio) hanno una categoria a parte: fuori dalla media del singolo pezzo
    .filter((it: { title?: string }) => {
      if (!riconosciBundle(it.title ?? "", tutte, imp)) return true;
      bundle++;
      return false;
    });
  // duplicati: stesso venditore con lo stesso titolo conta una volta sola, al prezzo più basso
  // (il venditore si usa solo qui, non si salva)
  const perChiave = new Map<string, number>();
  // deno-lint-ignore no-explicit-any
  tenuti.forEach((it: any, i: number) => {
    const a = daEbay(it);
    const totale = a.prezzo + (a.spedizione ?? 0);
    const k = it.seller?.username ? `${it.seller.username}|${chiaveTitolo(a.titolo)}` : `n${i}`;
    perChiave.set(k, Math.min(perChiave.get(k) ?? Infinity, totale));
  });
  const prezzi = [...perChiave.values()];
  return { prezzi, vecchi, senzaData, bundle, doppi: tenuti.length - prezzi.length };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: seg } = await db.from("segreti_interni").select("valore").eq("nome", "cron").single();
  const daCron = !!seg && req.headers.get("x-cron-secret") === seg.valore;
  if (!daCron) {
    // dal gestionale: serve un utente loggato e presente in utenti_autorizzati (oggi solo Francesco)
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer /, "");
    const utente = jwt ? (await db.auth.getUser(jwt)).data.user : null;
    if (!utente) return risposta("non autorizzato", 401);
    const { data: ok } = await db.from("utenti_autorizzati").select("user_id").eq("user_id", utente.id).maybeSingle();
    if (!ok) return risposta("utente non autorizzato", 403);
  }

  const { data: imp } = await db.from("impostazioni").select("*").eq("id", 1).single();
  // le ricerche messe in pausa nella pagina Ricerca di mercato (mercato_attivo = false) si saltano
  let q = db.from("ricerche").select("*").eq("attiva", true).neq("mercato_attivo", false);
  // dal gestionale si può chiedere l'analisi solo di alcuni componenti: { "ricerca_ids": [1, 2] }
  const corpo = await req.json().catch(() => ({}));
  if (Array.isArray(corpo?.ricerca_ids) && corpo.ricerca_ids.length) q = q.in("id", corpo.ricerca_ids.map(Number));
  const { data: ricerche } = await q;
  // per riconoscere i bundle servono tutte le ricerche attive
  const { data: attive } = await db.from("ricerche").select("*").eq("attiva", true);
  const tutte = (attive ?? []) as Ricerca[];
  let token: string;
  try {
    token = await tokenEbay();
  } catch (e) {
    return risposta({ errore: "chiavi eBay rifiutate", dettaglio: String(e) }, 502);
  }
  const righe = [];
  const errori: string[] = [];
  const sotto = Number((imp as { rif_sotto_media_pct?: number })?.rif_sotto_media_pct ?? 15);
  const maxGiorni = Number((imp as { eta_max_annunci_giorni?: number })?.eta_max_annunci_giorni ?? 60);
  for (const r of (ricerche ?? []) as Ricerca[]) {
    try {
      const { prezzi, vecchi, senzaData, bundle, doppi } = await prezziInVendita(token, r, imp as Impostazioni, maxGiorni, tutte);
      const { mediana, usati, quartile } = medianaPulita(prezzi);
      const eta = ` Esclusi ${vecchi} annunci pubblicati da più di ${maxGiorni} giorni` +
        (senzaData ? `; ${senzaData} senza data di pubblicazione tenuti` : "") +
        `; esclusi ${bundle} bundle o lotti e ${doppi} duplicati dello stesso venditore.`;
      const bastano = mediana !== null && quartile !== null && usati >= MINIMO_ANNUNCI;
      righe.push({
        ricerca_id: r.id,
        origine: "server",
        ebay_in_vendita: mediana,
        ebay_in_vendita_n: usati,
        rif_attuale: r.prezzo_rif,
        // con pochi annunci la proposta resta uguale al riferimento attuale (la colonna non accetta vuoti)
        // proposta = mediana ripulita meno la percentuale scelta da Francesco, arrotondata all'euro
        rif_proposto: bastano ? Math.round(mediana! * (1 - sotto / 100)) : r.prezzo_rif,
        stato: "proposta",
        note: bastano
          ? `Prezzi RICHIESTI (non di vendita) di ${usati} annunci usati attivi su eBay.it dall'Italia, spedizione inclusa: mediana ${mediana} € (primo quartile ${quartile} €), proposta = mediana meno ${sotto}%. Controlla i venduti prima di applicare.${eta}`
          : `Solo ${usati} annunci usati attivi su eBay.it: troppo pochi per una proposta, riferimento lasciato invariato.${eta}`,
      });
    } catch (e) {
      errori.push(String(e));
    }
  }
  const esiti: Record<string, number> = {};
  if (righe.length) {
    const { data: inserite, error } = await db.from("analisi_prezzi").insert(righe).select("id, note");
    if (error) errori.push(error.message);
    // applicazione automatica: le regole (minimo annunci, variazione massima, deriva, Manuale, pausa)
    // stanno nella funzione SQL applica_rif_auto, che fa tutto in una transazione
    for (const riga of inserite ?? []) {
      const { data: esito, error: e } = await db.rpc("applica_rif_auto", { p_analisi: riga.id });
      if (e) { errori.push(e.message); continue; }
      esiti[esito] = (esiti[esito] ?? 0) + 1;
      if (esito !== "applicata") {
        await db.from("analisi_prezzi").update({ note: `${riga.note} Non applicata in automatico: ${esito}.` }).eq("id", riga.id);
      }
    }
  }
  return risposta({ proposte: righe.length, applicate: esiti["applicata"] ?? 0, esiti, errori });
});

// Edge Function Supabase: proposta settimanale dei prezzi di riferimento.
// Per ogni ricerca attiva legge da eBay.it gli annunci USATI ATTIVI (prezzi richiesti, non di vendita:
// i venduti non sono nell'API pubblica), anche quelli sopra il prezzo massimo, e salva in analisi_prezzi
// la mediana e, come proposta, il primo quartile. Non cambia i riferimenti: li applica Francesco dal gestionale.
//
// Lanciata ogni lunedì da pg_cron (header x-cron-secret) oppure dal gestionale da un utente autenticato.
import { createClient } from "npm:@supabase/supabase-js@2";
import { daEbay, escluso, type Impostazioni, medianaPulita, type Ricerca } from "../_shared/filtri.ts";
import { corrisponde } from "../ricevi-email/estrai.ts";

const MINIMO_ANNUNCI = 5;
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
async function prezziInVendita(token: string, r: Ricerca, imp: Impostazioni): Promise<number[]> {
  const rif = Number(r.prezzo_rif);
  // per le RAM da portatile "notebook" e "laptop" sono normali nel titolo
  const extra = /sodimm/i.test(r.query) ? PAROLE_PC.filter((p) => !["notebook", "laptop", "portatile"].includes(p)) : PAROLE_PC;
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
  return ((await res.json()).itemSummaries ?? [])
    .map(daEbay)
    .filter((a: { titolo: string }) => corrisponde(a.titolo, r.query) && !escluso(a.titolo, conPc, imp))
    .map((a: { prezzo: number; spedizione: number | null }) => a.prezzo + (a.spedizione ?? 0));
}

Deno.serve(async (req) => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: seg } = await db.from("segreti_interni").select("valore").eq("nome", "cron").single();
  let autorizzato = !!seg && req.headers.get("x-cron-secret") === seg.valore;
  if (!autorizzato) {
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer /, "");
    if (jwt) autorizzato = !!(await db.auth.getUser(jwt)).data.user;
  }
  if (!autorizzato) return new Response("non autorizzato", { status: 401 });

  const { data: imp } = await db.from("impostazioni").select("*").eq("id", 1).single();
  // le ricerche messe in pausa nella pagina Ricerca di mercato (mercato_attivo = false) si saltano
  const { data: ricerche } = await db.from("ricerche").select("*").eq("attiva", true).neq("mercato_attivo", false);
  let token: string;
  try {
    token = await tokenEbay();
  } catch (e) {
    return new Response(JSON.stringify({ errore: "chiavi eBay rifiutate", dettaglio: String(e) }), { status: 502 });
  }
  const righe = [];
  const errori: string[] = [];
  for (const r of (ricerche ?? []) as Ricerca[]) {
    try {
      const { mediana, usati, quartile } = medianaPulita(await prezziInVendita(token, r, imp as Impostazioni));
      const bastano = mediana !== null && quartile !== null && usati >= MINIMO_ANNUNCI;
      righe.push({
        ricerca_id: r.id,
        origine: "server",
        ebay_in_vendita: mediana,
        ebay_in_vendita_n: usati,
        rif_attuale: r.prezzo_rif,
        // con pochi annunci la proposta resta uguale al riferimento attuale (la colonna non accetta vuoti)
        // gli annunci che restano invenduti a lungo alzano la mediana dei prezzi richiesti:
        // come proposta si usa il primo quartile, più vicino ai prezzi a cui l'usato si vende
        rif_proposto: bastano ? Math.round(quartile! / 5) * 5 : r.prezzo_rif,
        stato: "proposta",
        note: bastano
          ? `Prezzi RICHIESTI (non di vendita) di ${usati} annunci usati attivi su eBay.it dall'Italia, spedizione inclusa: mediana ${mediana} €, proposta = primo quartile ${quartile} € arrotondato. Controlla i venduti prima di applicare.`
          : `Solo ${usati} annunci usati attivi su eBay.it: troppo pochi per una proposta, riferimento lasciato invariato.`,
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
  return new Response(JSON.stringify({ proposte: righe.length, applicate: esiti["applicata"] ?? 0, esiti, errori }), { headers: { "Content-Type": "application/json" } });
});

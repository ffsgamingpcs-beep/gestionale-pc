// Edge Function Supabase: cerca le offerte su eBay.it per ogni ricerca attiva
// e salva le nuove nella tabella "annunci". Lanciata ogni 10 minuti da pg_cron.
//
// Chiamata solo da pg_cron con l'header x-cron-secret.
// Segreti richiesti (supabase secrets set ...): EBAY_CLIENT_ID, EBAY_CLIENT_SECRET.
// SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY sono forniti da Supabase.
import { createClient } from "npm:@supabase/supabase-js@2";
import { daEbay, type Impostazioni, type Ricerca, valuta } from "../_shared/filtri.ts";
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

async function cercaEbay(token: string, r: Ricerca, imp: Impostazioni) {
  const opzioni = imp.includi_aste ? "FIXED_PRICE|BEST_OFFER|AUCTION" : "FIXED_PRICE|BEST_OFFER";
  const filtri = [
    `price:[..${r.prezzo_max}]`, "priceCurrency:EUR", "conditions:{USED}",
    `buyingOptions:{${opzioni}}`, "deliveryCountry:IT",
  ];
  const url = new URL(EBAY_SEARCH_URL);
  url.search = new URLSearchParams({ q: r.query, filter: filtri.join(","), sort: "newlyListed", limit: "50" }).toString();
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      "X-EBAY-C-MARKETPLACE-ID": "EBAY_IT",
      "X-EBAY-C-ENDUSERCTX": "contextualLocation=country=IT",
    },
  });
  if (!res.ok) throw new Error(`ricerca '${r.nome}': ${res.status}`);
  return ((await res.json()).itemSummaries ?? []).map(daEbay);
}

Deno.serve(async (req) => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  // Solo pg_cron conosce questo codice (tabella "segreti_interni", leggibile solo lato server)
  const { data: seg } = await db.from("segreti_interni").select("valore").eq("nome", "cron").single();
  if (!seg || req.headers.get("x-cron-secret") !== seg.valore) return new Response("non autorizzato", { status: 401 });
  const { data: imp, error: e1 } = await db.from("impostazioni").select("*").eq("id", 1).single();
  const { data: ricerche, error: e2 } = await db.from("ricerche").select("*").eq("attiva", true);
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
  for (const r of ricerche as Ricerca[]) {
    try {
      const righe = [];
      for (const a of await cercaEbay(token, r, imp as Impostazioni)) {
        // eBay cerca in modo largo (es. "3080" in un giocattolo): il titolo deve contenere tutte le parole della ricerca
        if (!corrisponde(a.titolo, r.query)) continue;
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
  return new Response(JSON.stringify({ nuovi, errori }), { headers: { "Content-Type": "application/json" } });
});

// Edge Function: riceve le notifiche di Vinted e Facebook inoltrate da MacroDroid (Android).
// Accetta parametri nell'indirizzo (?app=&titolo=&testo=), JSON o modulo.
// Si accende e si spegne con impostazioni.notifiche_app_attive: quando è spenta non salva niente.
import { createClient } from "npm:@supabase/supabase-js@2";
import { corrisponde } from "../ricevi-email/estrai.ts";
import { valuta, type Impostazioni, type Ricerca } from "../_shared/filtri.ts";
import { fonteDaApp, idNotifica, leggiPrezzo, linkRicerca } from "./analizza.ts";

async function leggiDati(req: Request): Promise<Record<string, string>> {
  const dati: Record<string, string> = Object.fromEntries(new URL(req.url).searchParams);
  const tipo = req.headers.get("content-type") ?? "";
  try {
    if (tipo.includes("json")) Object.assign(dati, await req.json());
    else if (tipo.includes("form")) Object.assign(dati, Object.fromEntries(await req.formData()) as Record<string, string>);
  } catch { /* corpo vuoto o non valido: bastano i parametri */ }
  return dati;
}

const risposta = (esito: string) =>
  new Response(JSON.stringify({ esito }), { headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const dati = await leggiDati(req);
  const { data: seg } = await db.from("segreti_interni").select("valore").eq("nome", "telefono").single();
  if (!seg || (req.headers.get("x-chiave") ?? dati.chiave) !== seg.valore) return new Response("non autorizzato", { status: 401 });

  const { data: imp } = await db.from("impostazioni").select("*").eq("id", 1).single();
  // funzione sospesa: rispondo al telefono senza salvare nulla
  if (!imp?.notifiche_app_attive) return risposta("notifiche sospese");

  const app = dati.app ?? "", titolo = dati.titolo ?? "", testo = dati.testo ?? "";
  const esito = async (e: string) => {
    await db.from("notifiche_telefono").insert({ app, titolo, testo, esito: e });
    return risposta(e);
  };

  const fonte = fonteDaApp(app);
  if (!fonte) return esito("app non gestita");
  const completo = `${titolo} ${testo}`.trim();
  const { data: ricerche } = await db.from("ricerche").select("*").eq("attiva", true);
  const ricerca = (ricerche as Ricerca[]).sort((a, b) => b.query.length - a.query.length).find((r) => corrisponde(completo, r.query));
  if (!ricerca) return esito("nessuna ricerca corrispondente");

  const prezzo = leggiPrezzo(completo);
  const base = {
    fonte, id_esterno: idNotifica(fonte, completo), titolo: testo || titolo, spedizione: null,
    condizione: "Usato", tipo: "notifica app", venditore: "", luogo: "", url: linkRicerca(fonte, testo || titolo),
    ricerca_id: ricerca.id,
  };
  let riga;
  if (prezzo) {
    const v = valuta({ ...base, prezzo }, ricerca, imp as Impostazioni);
    if (!v) return esito("scartata da filtri o prezzo");
    riga = { ...base, prezzo, ...v };
  } else {
    // senza prezzo nella notifica: la segnaliamo comunque, se non contiene parole escluse
    if (!valuta({ ...base, prezzo: 0 }, { ...ricerca, prezzo_max: Number.MAX_SAFE_INTEGER }, imp as Impostazioni)) return esito("scartata da parole escluse");
    riga = { ...base, prezzo: null, totale: null, sconto_pct: null };
  }
  await db.from("annunci").upsert(riga, { onConflict: "fonte,id_esterno", ignoreDuplicates: true });
  return esito(prezzo ? "offerta salvata" : "segnalazione senza prezzo salvata");
});

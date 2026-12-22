// Edge Function: riceve le email di avviso inoltrate dallo script Google della Gmail aziendale,
// le salva, estrae gli annunci e tiene quelli che rispettano ricerche e prezzi.
import { createClient } from "npm:@supabase/supabase-js@2";
import { avvisoSubito, corrisponde, estraiCandidati, fonteDaMittente } from "./estrai.ts";
import { valuta, type Impostazioni, type Ricerca } from "../_shared/filtri.ts";

Deno.serve(async (req) => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: seg } = await db.from("segreti_interni").select("valore").eq("nome", "email").single();
  if (!seg || req.headers.get("x-email-secret") !== seg.valore) return new Response("non autorizzato", { status: 401 });

  const email = await req.json() as { id: string; mittente: string; oggetto: string; data: string; html: string };
  const { data: imp } = await db.from("impostazioni").select("*").eq("id", 1).single();
  const { data: ricerche } = await db.from("ricerche").select("*").eq("attiva", true);
  // le ricerche più specifiche prima (es. "rtx 4070 super" prima di "rtx 4070")
  const ordinate = (ricerche as Ricerca[]).sort((a, b) => b.query.length - a.query.length);

  const candidati = estraiCandidati(email.html ?? "", email.mittente ?? "");
  const righe = [];
  for (const c of candidati) {
    for (const r of ordinate) {
      if (!corrisponde(c.titolo, r.query)) continue;
      const annuncio = { ...c, spedizione: null, condizione: "Usato", tipo: "annuncio", venditore: "", luogo: "" };
      const v = valuta(annuncio, r, imp as Impostazioni);
      if (v) righe.push({ ...annuncio, ...v, ricerca_id: r.id });
      break;
    }
  }
  // Subito non mette gli annunci nell'email: salviamo una segnalazione con il link alla ricerca
  const avviso = !candidati.length && fonteDaMittente(email.mittente ?? "") === "subito"
    ? avvisoSubito(email.html ?? "", email.oggetto ?? "") : null;
  if (avviso) {
    const r = ordinate.find((x) => corrisponde(avviso.testo, x.query));
    righe.push({
      fonte: "subito", id_esterno: "avviso-" + email.id, ricerca_id: r?.id ?? null,
      titolo: `${avviso.nuovi} ${avviso.nuovi === 1 ? "nuovo annuncio" : "nuovi annunci"} su Subito per "${avviso.testo}"`,
      prezzo: null, spedizione: null, totale: null, sconto_pct: null,
      condizione: avviso.prezzoMax ? `ricerca Subito fino a ${avviso.prezzoMax} €` : "",
      tipo: "avviso ricerca", venditore: "", luogo: "", url: avviso.url,
      trovato_il: email.data,
    });
  }
  let nuovi = 0;
  if (righe.length) {
    const { data } = await db.from("annunci").upsert(righe, { onConflict: "fonte,id_esterno", ignoreDuplicates: true }).select("id_esterno");
    nuovi = data?.length ?? 0;
  }
  await db.from("email_avvisi").upsert({
    id: email.id, mittente: email.mittente, oggetto: email.oggetto, ricevuta_il: email.data,
    // l'HTML si conserva solo per le email di avviso annunci: quelle di servizio (codici, account) non restano nel database
    html: candidati.length || avviso || /annunc/i.test(email.oggetto ?? "") ? email.html : null, candidati: candidati.length, offerte: righe.length,
  }, { onConflict: "id" });
  return new Response(JSON.stringify({ candidati: candidati.length, offerte: righe.length, nuovi }), { headers: { "Content-Type": "application/json" } });
});

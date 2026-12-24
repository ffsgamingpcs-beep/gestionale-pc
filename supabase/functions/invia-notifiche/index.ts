// Edge Function Supabase: notifiche push (Web Push) sul telefono di Francesco per le nuove offerte.
// - da pg_cron ogni 5 minuti (header x-cron-secret): una sola notifica con tutte le offerte nuove non ancora notificate.
//   Cosa notificare lo sceglie Francesco dal gestionale: impostazioni.push_fonti (store), push_tipi (offerta, asta,
//   bundle, avviso), push_sconto_min (% rispetto al riferimento) e ricerche.push_attivo (per componente).
//   Aste salvate (interessante) in scadenza: avviso agli anticipi in impostazioni.push_aste_anticipi, se push_aste_salvate.
//   Super notifica (push_super_attiva / push_super_sconto_min): una per annuncio, con super:true per sw.js,
//   e anche su ntfy (priorità massima) se c'è il canale 'ntfy_topic' in segreti_interni.
//   Nessuna pausa notturna: Francesco usa il "non disturbare" del telefono.
// - dal gestionale con { "prova": true } e l'utente loggato (in utenti_autorizzati): notifica di prova ai suoi dispositivi.
// Le chiavi VAPID stanno in segreti_interni (vapid_privata / vapid_pubblica), leggibile solo lato server, mai nel repo.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const risposta = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...CORS, "Content-Type": "application/json" } });

type Iscrizione = { id: number; endpoint: string; p256dh: string; auth: string };
const euro = (n: unknown) => `${Math.round(Number(n))} €`;
const corto = (t: string, n = 70) => (t.length > n ? t.slice(0, n - 1) + "…" : t);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: segreti } = await db.from("segreti_interni").select("nome, valore").in("nome", ["cron", "vapid_privata", "vapid_pubblica", "ntfy_topic"]);
  const s = Object.fromEntries((segreti ?? []).map((x: { nome: string; valore: string }) => [x.nome, x.valore]));
  const daCron = !!s.cron && req.headers.get("x-cron-secret") === s.cron;
  let utenteId: string | null = null;
  if (!daCron) {
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer /, "");
    const utente = jwt ? (await db.auth.getUser(jwt)).data.user : null;
    if (!utente) return risposta({ errore: "non autorizzato" }, 401);
    const { data: ok } = await db.from("utenti_autorizzati").select("user_id").eq("user_id", utente.id).maybeSingle();
    if (!ok) return risposta({ errore: "utente non autorizzato" }, 403);
    utenteId = utente.id;
  }
  if (!s.vapid_privata || !s.vapid_pubblica) return risposta({ errore: "chiavi VAPID mancanti" }, 500);
  webpush.setVapidDetails("https://ffsgamingpcs-beep.github.io", s.vapid_pubblica, s.vapid_privata);

  const corpo = await req.json().catch(() => ({}));
  const prova = !!corpo?.prova;
  if (prova && !utenteId && !daCron) return risposta({ errore: "non autorizzato" }, 401);

  let q = db.from("push_iscrizioni").select("id, endpoint, p256dh, auth");
  if (prova && utenteId) q = q.eq("user_id", utenteId);
  const { data: iscrizioni } = await q;

  const invia = async (msg: { title: string; body: string; url: string; tag: string; super?: boolean }) => {
    let inviate = 0;
    const errori: string[] = [];
    for (const i of (iscrizioni ?? []) as Iscrizione[]) {
      try {
        await webpush.sendNotification({ endpoint: i.endpoint, keys: { p256dh: i.p256dh, auth: i.auth } }, JSON.stringify(msg), { TTL: 6 * 3600 });
        inviate++;
        await db.from("push_iscrizioni").update({ ultimo_invio: new Date().toISOString(), ultimo_errore: null }).eq("id", i.id);
      } catch (e) {
        const codice = (e as { statusCode?: number }).statusCode;
        // dispositivo disiscritto o permesso revocato: l'iscrizione non vale più
        if (codice === 404 || codice === 410) await db.from("push_iscrizioni").delete().eq("id", i.id);
        else await db.from("push_iscrizioni").update({ ultimo_errore: String(e).slice(0, 300) }).eq("id", i.id);
        errori.push(`${codice ?? ""} ${String(e).slice(0, 120)}`);
      }
    }
    return { inviate, errori };
  };

  if (prova) {
    // { prova: true, super: true }: prova della super notifica (push che resta sullo schermo + ntfy con suoneria)
    if (corpo?.super) {
      let ntfy: number | string = "canale non configurato";
      if (s.ntfy_topic) {
        const r = await fetch("https://ntfy.sh/", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ topic: s.ntfy_topic, priority: 5, tags: ["fire"], title: "PROVA super offerta -55%: 99 €", message: "Prova della suoneria per le super offerte del gestionale." }),
        }).catch(() => null);
        ntfy = r?.status ?? "errore di rete";
      }
      const esito = await invia({ title: "🔥 PROVA super offerta -55%: 99 €", body: "Prova: questa notifica resta sullo schermo finché non la tocchi.", url: "./#offerte", tag: "prova-super", super: true });
      return risposta({ dispositivi: (iscrizioni ?? []).length, ...esito, ntfy });
    }
    const esito = await invia({ title: "Gestionale PC", body: "Notifica di prova: le notifiche funzionano su questo dispositivo.", url: "./", tag: "prova" });
    return risposta({ dispositivi: (iscrizioni ?? []).length, ...esito });
  }

  const { data: imp } = await db.from("impostazioni")
    .select("push_attive, push_fonti, push_tipi, push_sconto_min, push_aste_salvate, push_aste_anticipi, push_super_attiva, push_super_sconto_min")
    .eq("id", 1).single();
  const { data: ricerche } = await db.from("ricerche").select("id, push_attivo, prezzo_max");
  const maxDi = new Map<number, number>((ricerche ?? []).map((r: { id: number; prezzo_max: number }) => [r.id, Number(r.prezzo_max)]));

  // Aste salvate (segnate interessante) in scadenza: un avviso per ogni anticipo scelto (es. 60 e 15 minuti), mai ripetuto.
  // Interruttore a parte (push_aste_salvate): non dipende da store, tipi, sconto o componente.
  const aste = { avvisate: 0, inviate: 0, errori: [] as string[] };
  const anticipi = ((imp?.push_aste_anticipi ?? [60, 15]) as number[]).map(Number).filter((n) => n > 0);
  if (imp?.push_attive !== false && imp?.push_aste_salvate !== false && anticipi.length) {
    const ora = Date.now();
    const { data: salvate } = await db.from("annunci")
      .select("fonte, id_esterno, titolo, url, totale, num_offerte, scade_il, ricerca_id, avvisi_asta")
      .eq("tipo", "asta").eq("stato", "interessante")
      .gt("scade_il", new Date(ora).toISOString())
      .lte("scade_il", new Date(ora + Math.max(...anticipi) * 60_000).toISOString());
    for (const a of (salvate ?? []) as Record<string, unknown>[]) {
      const mancano = (new Date(String(a.scade_il)).getTime() - ora) / 60_000;
      const giaFatti = (a.avvisi_asta ?? []) as number[];
      const dovuti = anticipi.filter((t) => mancano <= t);
      if (!dovuti.some((t) => !giaFatti.includes(t))) continue;
      const min = Math.max(1, Math.round(mancano));
      const max = maxDi.get(Number(a.ricerca_id));
      const offerta = a.totale !== null ? `offerta ${euro(a.totale)}` + (a.num_offerte != null ? ` (${a.num_offerte} offerte)` : "") : "offerta non nota";
      const confronto = max === undefined || !Number.isFinite(max) ? ""
        : a.totale !== null && Number(a.totale) > max ? ` · SOPRA il tuo massimo di ${euro(max)}` : ` · tuo massimo ${euro(max)}`;
      // senza dispositivi iscritti non si segna nulla: l'avviso parte appena il telefono si iscrive
      if (!(iscrizioni ?? []).length) continue;
      const esitoAsta = await invia({
        title: `Asta in scadenza tra ${min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`}`,
        body: `${corto(String(a.titolo), 60)}: ${offerta}${confronto}`,
        url: String(a.url || "./#aste"),
        tag: `asta-${a.id_esterno}`,
      });
      aste.inviate += esitoAsta.inviate;
      aste.errori.push(...esitoAsta.errori);
      aste.avvisate++;
      await db.from("annunci").update({ avvisi_asta: [...new Set([...giaFatti, ...dovuti])] })
        .eq("fonte", a.fonte).eq("id_esterno", a.id_esterno);
    }
  }

  const senzaPush = new Set((ricerche ?? []).filter((r: { push_attivo: boolean }) => r.push_attivo === false).map((r: { id: number }) => r.id));
  // "Da trattare": annunci a prezzo fisso (non bundle) sopra il prezzo massimo della ricerca, salvati dalle ricerche
  // su Subito/FB/Vinted. Francesco non li vuole nelle notifiche.
  const daTrattare = (a: Record<string, unknown>) =>
    !a.bundle && a.tipo !== "asta" && a.totale !== null && maxDi.has(Number(a.ricerca_id)) &&
    Number(a.totale) > (maxDi.get(Number(a.ricerca_id)) ?? Infinity);
  const fonti: string[] = imp?.push_fonti ?? ["ebay", "subito", "facebook", "vinted"];
  const tipi: string[] = imp?.push_tipi ?? ["offerta", "bundle"];
  const scontoMin = Number(imp?.push_sconto_min ?? 0);
  const tipoDi = (a: Record<string, unknown>) =>
    a.bundle ? "bundle" : a.tipo === "asta" ? "asta" : a.totale === null ? "avviso" : "offerta";
  const { data: nuovi } = await db.from("annunci")
    .select("id_esterno, fonte, titolo, url, totale, sconto_pct, tipo, bundle, bundle_affidabile, stato, ricerca_id")
    .eq("notificato", false).order("sconto_pct", { ascending: false, nullsFirst: false }).limit(500);
  const tutti = nuovi ?? [];
  // Super notifica: prezzo almeno push_super_sconto_min % sotto il riferimento (offerte a prezzo fisso e bundle affidabili,
  // non aste e non "Da trattare"). Una notifica per annuncio, con il link diretto, che resta sullo schermo finché non la tocchi.
  // Vale per tutti gli store e componenti: Francesco non vuole perderle.
  const sogliaSuper = Number(imp?.push_super_sconto_min ?? 50);
  const superOn = imp?.push_attive !== false && imp?.push_super_attiva !== false;
  const eSuper = (a: Record<string, unknown>) =>
    superOn && a.stato === "nuovo" && a.tipo !== "asta" && a.sconto_pct !== null && Number(a.sconto_pct) >= sogliaSuper &&
    (!a.bundle || a.bundle_affidabile === true) && !daTrattare(a);
  const superOfferte = tutti.filter(eSuper).slice(0, 5);
  const superInviate = { annunci: superOfferte.length, inviate: 0, ntfy: 0, errori: [] as string[] };
  // ntfy (app Android scelta da Francesco per la suoneria tipo sveglia): canale segreto in segreti_interni 'ntfy_topic', priorità massima
  if (s.ntfy_topic) {
    for (const a of superOfferte as Record<string, unknown>[]) {
      try {
        const r = await fetch("https://ntfy.sh/", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            topic: s.ntfy_topic, priority: 5, tags: ["fire"],
            title: `SUPER OFFERTA -${Math.round(Number(a.sconto_pct))}%: ${euro(a.totale)}`,
            message: corto(String(a.titolo), 200), click: String(a.url || ""),
          }),
        });
        if (r.ok) superInviate.ntfy++;
        else superInviate.errori.push(`ntfy ${r.status}`);
      } catch (e) {
        superInviate.errori.push(`ntfy ${String(e).slice(0, 80)}`);
      }
    }
  }
  if ((iscrizioni ?? []).length) {
    for (const a of superOfferte as Record<string, unknown>[]) {
      const e = await invia({
        title: `🔥 SUPER OFFERTA -${Math.round(Number(a.sconto_pct))}%: ${euro(a.totale)}`,
        body: corto(String(a.titolo), 100),
        url: String(a.url || "./#offerte"),
        tag: `super-${a.fonte}-${a.id_esterno}`,
        super: true,
      });
      superInviate.inviate += e.inviate;
      superInviate.errori.push(...e.errori);
    }
  }
  const giaSuper = new Set(superOfferte.map((a: Record<string, unknown>) => `${a.fonte}|${a.id_esterno}`));
  const daAvvisare = tutti.filter((a: Record<string, unknown>) =>
    !giaSuper.has(`${a.fonte}|${a.id_esterno}`) && a.stato === "nuovo" && fonti.includes(String(a.fonte)) && tipi.includes(tipoDi(a)) &&
    !senzaPush.has(Number(a.ricerca_id)) && !daTrattare(a) &&
    (scontoMin <= 0 || (a.sconto_pct !== null && Number(a.sconto_pct) >= scontoMin))
  );
  let esito = { inviate: 0, errori: [] as string[] };
  if (imp?.push_attive !== false && daAvvisare.length && (iscrizioni ?? []).length) {
    const primo = daAvvisare[0] as Record<string, unknown>;
    const sconto = primo.sconto_pct !== null ? ` (-${Math.round(Number(primo.sconto_pct))}%)` : "";
    const prezzo = primo.totale !== null ? `: ${euro(primo.totale)}${sconto}` : "";
    const altri = daAvvisare.length - 1;
    esito = await invia({
      title: daAvvisare.length > 1 ? `${daAvvisare.length} nuove offerte`
        : ({ bundle: "Nuovo bundle", asta: "Nuova asta", avviso: "Nuovi annunci", offerta: "Nuova offerta" } as Record<string, string>)[tipoDi(primo)],
      body: `${corto(String(primo.titolo))}${prezzo}` + (altri ? ` e altre ${altri}` : ""),
      url: "./#offerte",
      tag: "offerte",
    });
  }
  // tutto ciò che è stato guardato è segnato, anche se non meritava una notifica (aste, avvisi senza prezzo...)
  for (const fonte of [...new Set(tutti.map((a: { fonte: string }) => a.fonte))]) {
    const ids = tutti.filter((a: { fonte: string }) => a.fonte === fonte).map((a: { id_esterno: string }) => a.id_esterno);
    for (let i = 0; i < ids.length; i += 100) {
      await db.from("annunci").update({ notificato: true }).eq("fonte", fonte).in("id_esterno", ids.slice(i, i + 100));
    }
  }
  return risposta({ guardati: tutti.length, in_notifica: daAvvisare.length, dispositivi: (iscrizioni ?? []).length, ...esito, aste_salvate: aste, super: superInviate });
});

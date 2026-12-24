// Estrae gli annunci dalle email di avviso (Subito, Facebook, ...) e li abbina alle ricerche.

export interface Candidato { fonte: string; id_esterno: string; titolo: string; prezzo: number; url: string }

const ENTITA: Record<string, string> = { "&amp;": "&", "&nbsp;": " ", "&euro;": "€", "&quot;": '"', "&#39;": "'", "&lt;": "<", "&gt;": ">" };
const decodifica = (s: string) =>
  s.replace(/&(amp|nbsp|euro|quot|#39|lt|gt);/g, (m) => ENTITA[m] ?? m).replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
const soloTesto = (html: string) => decodifica(html.replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

export function fonteDaMittente(mittente: string): string {
  const m = mittente.toLowerCase();
  if (m.includes("subito")) return "subito";
  if (m.includes("facebook") || m.includes("facebookmail")) return "facebook";
  if (m.includes("vinted")) return "vinted";
  if (m.includes("ebay")) return "ebay_email";
  return "email";
}

/** Prezzo in formato italiano: "1.250 €", "€ 320", "320,00 €" */
export function leggiPrezzo(testo: string): number | null {
  const m = testo.match(/€\s*(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:,\d{1,2})?)/) ??
    testo.match(/(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:,\d{1,2})?)\s*(?:€|EUR|euro)/i);
  if (!m) return null;
  const n = Number(m[1].replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function idDaUrl(url: string): string {
  const sub = url.match(/-(\d{6,})\.htm/);           // subito: ...-123456789.htm
  if (sub) return sub[1];
  const fb = url.match(/marketplace\/item\/(\d+)/);   // facebook: /marketplace/item/123
  if (fb) return fb[1];
  let h = 0;
  for (const c of url.split("?")[0]) h = (h * 31 + c.charCodeAt(0)) | 0;
  return "u" + (h >>> 0).toString(36);
}

/** Trova i link agli annunci nell'HTML e il prezzo vicino a ciascuno. */
export function estraiCandidati(html: string, mittente: string): Candidato[] {
  const fonte = fonteDaMittente(mittente);
  const visti = new Map<string, Candidato>();
  const re = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const url = decodifica(m[1]);
    if (!/^https?:/.test(url) || /unsubscribe|disiscri|preferenz|settings|privacy|help|aiuto/i.test(url)) continue;
    const titolo = soloTesto(m[2]);
    // il prezzo può stare dentro il link o subito dopo
    const dopo = soloTesto(html.slice(re.lastIndex, re.lastIndex + 600));
    const prezzo = leggiPrezzo(titolo) ?? leggiPrezzo(dopo);
    if (!prezzo) continue;
    const titoloPulito = titolo.replace(/€\s*[\d.,]+|[\d.,]+\s*€/g, "").trim();
    const id = idDaUrl(url);
    const prec = visti.get(id);
    if (titoloPulito.length >= 4 && (!prec || titoloPulito.length > prec.titolo.length)) {
      visti.set(id, { fonte, id_esterno: id, titolo: titoloPulito, prezzo, url });
    }
  }
  return [...visti.values()];
}

/** Stessa sintassi delle ricerche eBay: parole tutte presenti, "(a, b)" = una delle due. */
export function corrisponde(titolo: string, query: string): boolean {
  // un punto vale come lettera solo prima di una cifra ("m.2"): "4070 SUPER...TRATTABILE" ha la parola "super"
  const base = titolo.toLowerCase().replace(/\.(?!\d)/g, " ").replace(/[^a-z0-9.à-ù]+/g, " ").split(" ").filter(Boolean);
  // "rtx4070" vale anche come "rtx 4070", "9060xt" come "9060 xt", "16gb" come "16 gb";
  // solo per sigle note, così un codice ricambio come "lta9060" non diventa "9060"
  const staccate = base.flatMap((p) =>
    p.replace(/^(rtx|gtx|rx|ddr)(\d)/, "$1 $2").replace(/(\d)(xtx|xt|ti|gb|tb|super)$/, "$1 $2").split(" ")
  );
  const parole = new Set([...base, ...staccate]);
  const gruppi = query.toLowerCase().match(/\([^)]*\)|\S+/g) ?? [];
  return gruppi.every((g) =>
    g.startsWith("(")
      ? g.slice(1, -1).split(",").map((x) => x.trim()).some((alt) => alt.split(/\s+/).every((p) => parole.has(p)))
      : parole.has(g)
  );
}

export interface AvvisoRicerca { testo: string; nuovi: number; prezzoMax: number | null; url: string }

/** Le email di Subito non contengono gli annunci: solo il nome della ricerca salvata,
 *  quanti annunci nuovi ci sono e il link "Vedi i nuovi annunci" alla ricerca. */
export function avvisoSubito(html: string, oggetto: string): AvvisoRicerca | null {
  const o = oggetto.match(/^(.*?) in .*? ha (\d+)\+? nuov[oi] annunc/i);
  const link = html.match(/<a\b[^>]*href\s*=\s*["'](https:\/\/www\.subito\.it\/annunci-[^"']+)["'][^>]*>\s*Vedi i nuovi annunci/i)
    ?? html.match(/href\s*=\s*["'](https:\/\/www\.subito\.it\/annunci-[^"']+)["']/i);
  if (!o || !link) return null;
  const u = new URL(decodifica(link[1]));
  for (const k of [...u.searchParams.keys()]) if (k.startsWith("utm_") || k === "kxconfid") u.searchParams.delete(k);
  const url = u.toString();
  const q = u.searchParams.get("q");
  const prezzo = soloTesto(html).match(/Prezzo \(€\)\s*fino a ([\d.]+)/i);
  return {
    testo: q ?? o[1],
    nuovi: Number(o[2]),
    prezzoMax: prezzo ? Number(prezzo[1].replace(/\./g, "")) : null,
    url,
  };
}

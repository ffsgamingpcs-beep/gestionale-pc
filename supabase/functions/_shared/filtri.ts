// Logica di filtro delle offerte, condivisa e testabile senza rete.
import { corrisponde } from "../ricevi-email/estrai.ts";

export interface Ricerca {
  id: number;
  nome: string;
  query: string;
  escludi: string[];
  prezzo_max: number;
  prezzo_rif: number;
  /** % del riferimento sotto cui un annuncio a prezzo fisso è scartato (default 40, modificabile da Francesco) */
  scarta_sotto_pct?: number | null;
}

export interface Impostazioni {
  sconto_minimo_percento: number;
  includi_aste: boolean;
  parole_escluse_globali: string[];
}

export interface Annuncio {
  fonte: string;
  id_esterno: string;
  titolo: string;
  prezzo: number;
  spedizione: number | null;
  condizione: string;
  tipo: string;
  venditore: string;
  luogo: string;
  url: string;
  scade_il?: string | null;
  num_offerte?: number | null;
  pubblicato_il?: string | null;
}

/** Ritorna { totale, sconto_pct } se l'annuncio è un'offerta valida, altrimenti null.
 *  Decide solo il prezzo massimo della ricerca: in automatico il database lo tiene a
 *  "riferimento meno sconto_minimo_percento", in manuale è quello scelto dall'utente. */
/** true se il titolo contiene una parola esclusa (globale o della ricerca).
 *  Parole intere, così "ti" scarta "3060 ti" ma non "titanium"; "so-dimm" vale come "so dimm". */
export function escluso(titolo: string, r: Ricerca, imp: Impostazioni): boolean {
  // un punto vale come lettera solo prima di una cifra ("m.2", "4.0"): "SUPER...TRATTABILE" sono due parole
  const norm = (t: string) => " " + t.toLowerCase().replace(/\.(?!\d)/g, " ").replace(/[^a-z0-9.à-ù]+/g, " ").trim() + " ";
  const t = norm(titolo);
  // una parola esclusa globale che fa parte della ricerca non vale per quella ricerca
  // (es. "alimentatore" scarta gli accessori delle schede video ma non la ricerca "alimentatore 600w")
  const q = norm(r.query ?? "");
  const globali = (imp.parole_escluse_globali ?? []).map(norm).filter((w) => !q.includes(w));
  return [...globali, ...(r.escludi ?? []).map(norm)].some((w) => w.trim() !== "" && t.includes(w));
}

/** Frazione del riferimento sotto cui si scarta (ricerche.scarta_sotto_pct, default 40%). */
export function sogliaScarto(r: Ricerca): number {
  const p = Number(r.scarta_sotto_pct ?? 40);
  return Number.isFinite(p) ? Math.min(Math.max(p, 0), 95) / 100 : 0.4;
}

export function valuta(a: Annuncio, r: Ricerca, imp: Impostazioni): { totale: number; sconto_pct: number } | null {
  if (escluso(a.titolo, r, imp)) return null;
  const totale = a.prezzo + (a.spedizione ?? 0);
  if (totale > Number(r.prezzo_max)) return null;
  // sotto scarta_sotto_pct (40% di partenza) del riferimento è quasi sempre un accessorio, una scatola o un pezzo rotto;
  // non vale per le aste, che partono basse e salgono
  if (a.tipo !== "asta" && totale < Number(r.prezzo_rif) * sogliaScarto(r)) return null;
  const sconto = Number(r.prezzo_rif) > 0 ? (1 - totale / Number(r.prezzo_rif)) * 100 : 0;
  return { totale: Math.round(totale * 100) / 100, sconto_pct: Math.round(sconto * 10) / 10 };
}

/** true per gli oggetti eBay "Per parti di ricambio o non funzionante" (conditionId 7000).
 *  Il filtro conditions:{USED} della Browse API li include, quindi vanno tolti a mano.
 *  Il testo serve solo di riserva, se manca l'identificativo. */
// deno-lint-ignore no-explicit-any
export function perRicambi(it: any): boolean {
  if (String(it?.conditionId ?? "") === "7000") return true;
  return /ricambi|non funzionante|for parts|not working|defekt|pour pi[eè]ces|para piezas|no funciona/i.test(String(it?.condition ?? ""));
}

/** Francesco (25/12/2026): solo oggetti che si trovano in Europa (continente, compresi Regno Unito e Svizzera).
 *  Stati Uniti, Cina, Hong Kong, Giappone e il resto del mondo si scartano. Senza paese l'annuncio resta. */
const PAESI_EUROPA = new Set([
  "AD", "AL", "AT", "BA", "BE", "BG", "BY", "CH", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "FO", "FR", "GB", "GG", "GI", "GR",
  "HR", "HU", "IE", "IM", "IS", "IT", "JE", "LI", "LT", "LU", "LV", "MC", "MD", "ME", "MK", "MT", "NL", "NO", "PL", "PT", "RO",
  "RS", "SE", "SI", "SK", "SM", "UA", "VA", "XK",
]);
// deno-lint-ignore no-explicit-any
export function fuoriEuropa(it: any): boolean {
  const paese = String(it?.itemLocation?.country ?? "").toUpperCase();
  return paese !== "" && !PAESI_EUROPA.has(paese);
}

/** Converte un risultato della Browse API di eBay nel nostro formato. */
// deno-lint-ignore no-explicit-any
export function daEbay(it: any): Annuncio {
  const opzioni: string[] = it.buyingOptions ?? [];
  const asta = opzioni.includes("AUCTION");
  let prezzo = Number(it.price?.value ?? 0);
  if (asta && it.currentBidPrice) prezzo = Number(it.currentBidPrice.value);
  let spedizione: number | null = null;
  for (const s of it.shippingOptions ?? []) {
    if (s.shippingCost) { spedizione = Number(s.shippingCost.value); break; }
  }
  const l = it.itemLocation ?? {};
  return {
    fonte: "ebay",
    id_esterno: it.itemId,
    titolo: it.title ?? "",
    prezzo,
    spedizione,
    condizione: it.condition ?? "",
    tipo: asta ? "asta" : "compralo subito",
    // lo username del venditore non si salva: niente dati personali di utenti eBay nel database
    venditore: "",
    luogo: [l.city, l.country].filter(Boolean).join(", "),
    url: it.itemWebUrl ?? "",
    scade_il: asta ? (it.itemEndDate ?? null) : null,
    num_offerte: asta ? Number(it.bidCount ?? 0) : null,
    pubblicato_il: it.itemCreationDate ?? null,
  };
}

/** Mediana e primo quartile dei prezzi dopo aver tolto i valori anomali (fuori da 1,5 volte lo scarto interquartile). */
export function medianaPulita(prezzi: number[]): { mediana: number | null; usati: number; quartile: number | null } {
  const v = [...prezzi].sort((a, b) => a - b);
  if (!v.length) return { mediana: null, usati: 0, quartile: null };
  const q = (p: number) => v[Math.min(v.length - 1, Math.floor(p * (v.length - 1)))];
  const iqr = q(0.75) - q(0.25);
  const buoni = v.length >= 4 ? v.filter((x) => x >= q(0.25) - 1.5 * iqr && x <= q(0.75) + 1.5 * iqr) : v;
  const m = buoni.length % 2 ? buoni[(buoni.length - 1) / 2] : (buoni[buoni.length / 2 - 1] + buoni[buoni.length / 2]) / 2;
  // primo quartile: il prezzo sotto cui sta un quarto degli annunci, più vicino a quanto si vende davvero
  const q1 = buoni[Math.floor(0.25 * (buoni.length - 1))];
  return { mediana: Math.round(m * 100) / 100, usati: buoni.length, quartile: Math.round(q1 * 100) / 100 };
}

/** Parole della ricerca che distinguono le varianti: capacità ("4tb", "16gb") e sigle con numeri ("4070", "7700x"). */
export function paroleChiave(query: string): string[][] {
  const gruppi = query.toLowerCase().match(/\([^)]*\)|\S+/g) ?? [];
  const chiave = (p: string) => /^\d/.test(p); // "m.2" e "ddr5" non distinguono le varianti
  return gruppi
    .map((g) => g.startsWith("(") ? g.slice(1, -1).split(",").map((x) => x.trim()).filter((x) => x.split(/\s+/).every(chiave)) : (chiave(g) ? [g] : []))
    .filter((alt) => alt.length);
}

/** Testo degli attributi di una variante eBay, con "4 TB" anche come "4tb". */
// deno-lint-ignore no-explicit-any
export function testoVariante(v: any): string {
  const t = ((v?.localizedAspects ?? []) as { value?: string }[]).map((a) => String(a.value ?? "")).join(" ").toLowerCase();
  return " " + t.replace(/[^a-z0-9.]+/g, " ") + " " + t.replace(/(\d)\s+(gb|tb)\b/g, "$1$2").replace(/[^a-z0-9.]+/g, " ") + " ";
}

/** Inserzioni con più varianti (es. SSD 1/2/4 TB): la ricerca mostra il prezzo della più economica.
 *  Ritorna la variante più economica che corrisponde davvero alla ricerca, oppure null se non si può stabilire.
 *  Se le varianti non differiscono per numeri (es. solo colore), vanno bene tutte. */
// deno-lint-ignore no-explicit-any
export function varianteGiusta(varianti: any[], query: string): any | null {
  if (!varianti.length) return null;
  const numeriche = varianti.some((v) => /\d/.test(testoVariante(v)));
  const prezzo = (v: { price?: { value?: string } }) => Number(v?.price?.value ?? Infinity);
  if (!numeriche) return [...varianti].sort((a, b) => prezzo(a) - prezzo(b))[0];
  const chiavi = paroleChiave(query);
  if (!chiavi.length) return null;
  const giuste = varianti.filter((v) => {
    const t = testoVariante(v);
    return chiavi.every((alt) => alt.some((p) => t.includes(" " + p + " ")));
  });
  return giuste.length ? giuste.sort((a, b) => prezzo(a) - prezzo(b))[0] : null;
}

// ---------------------------------------------------------------------------
// Bundle (più componenti nello stesso annuncio) e annunci duplicati


export interface Pezzo { ricerca_id: number; nome: string; rif: number }
export interface Bundle { pezzi: Pezzo[]; affidabile: boolean; rif_somma: number }

const PC_COMPLETO = ["pc", "computer", "desktop", "tower", "workstation", "completo", "fisso", "notebook", "laptop", "portatile"];
const normT = (t: string) => " " + t.toLowerCase().replace(/\.(?!\d)/g, " ").replace(/[^a-z0-9.à-ù]+/g, " ").trim() + " ";
// più pezzi uguali: "lotto", "stock di", "2x RTX 3080", "3 schede video" (non "2x16GB", kit di RAM, né "Gen 4.0 x 4 SSD")
const LOTTO = /\blott[oi]\b(?!\s+(?:di\s+)?1\b)|\bstock di\b|\b[2-9]\s?x\s?(rtx|gtx|rx|radeon|geforce|ryzen|intel|core|ssd|nvme|scheda|schede|processori)\b|\b[2-9]\s+(schede video|processori|cpu|gpu)\b/i;
const PAROLE_BUNDLE = /\b(bundle|combo|pacchetto|kit aggiornamento|kit upgrade|upgrade kit)\b/i;

/** Riconosce un bundle dal titolo: due o più componenti delle ricerche ("Ryzen 5 7600 + B650 + 32GB DDR5"),
 *  oppure più pezzi uguali ("lotto 2 RTX 3080"). PC completi e portatili non sono bundle.
 *  affidabile = ogni parte separata da "+" corrisponde a una sola ricerca: solo allora la somma dei riferimenti vale.
 *  Una compatibilità ("backplate per B550") non conta: le esclusioni della ricerca ("per", "backplate"...) valgono per ogni parte. */
export function riconosciBundle(titolo: string, ricerche: Ricerca[], imp: Impostazioni): Bundle | null {
  if (PC_COMPLETO.some((p) => normT(titolo).includes(" " + p + " "))) return null;
  const trova = (testo: string) => ricerche.filter((r) => corrisponde(testo, r.query) && !escluso(testo, r, imp));
  const pezzo = (r: Ricerca): Pezzo => ({ ricerca_id: r.id, nome: r.nome, rif: Number(r.prezzo_rif) });
  const fine = (pezzi: Pezzo[], affidabile: boolean): Bundle =>
    ({ pezzi, affidabile, rif_somma: Math.round(pezzi.reduce((s, p) => s + p.rif, 0) * 100) / 100 });

  const parti = titolo.split(/\s*(?:\+|&|\bpiù\b|\bpiu\b)\s*/i).map((s) => s.trim()).filter((s) => s.length >= 2);
  if (parti.length >= 2) {
    const pezzi: Pezzo[] = [];
    let affidabile = true;
    for (const parte of parti) {
      const m = trova(parte);
      if (m.length !== 1) affidabile = false; // parte non riconosciuta (dissipatore, scatola...) o ambigua
      if (m.length) pezzi.push(pezzo(m[0]));
    }
    if (pezzi.length >= 2) return fine(pezzi, affidabile && !LOTTO.test(titolo));
  }
  const interi = trova(titolo);
  const distinti = [...new Map(interi.map((r) => [r.id, r])).values()];
  if (LOTTO.test(titolo) && distinti.length) {
    // "lotto 3 RTX 3080", "2x RTX 3080": si ripete il pezzo; senza numero chiaro ne resta uno (e non è affidabile)
    const n = Number(titolo.match(/\b([2-9])\s?x\s?(?:rtx|gtx|rx|radeon|geforce|ryzen|intel|core|ssd|nvme|scheda|schede|processori)\b|\blott[oi]\s+(?:di\s+)?([2-9])\b|\b([2-9])\s+(?:schede|processori|cpu|gpu)\b/i)?.slice(1).find(Boolean) ?? 1);
    const pezzi = distinti.length === 1 ? Array.from({ length: n }, () => pezzo(distinti[0])) : distinti.map(pezzo);
    return fine(pezzi, false);
  }
  if (PAROLE_BUNDLE.test(titolo) && distinti.length >= 2) return fine(distinti.map(pezzo), false);
  return null;
}

/** true se l'annuncio a prezzo fisso è stato pubblicato più di maxGiorni fa (le aste e le date mancanti passano). */
export function troppoVecchio(a: Annuncio, maxGiorni: number): boolean {
  if (a.tipo === "asta" || !a.pubblicato_il || !(maxGiorni > 0)) return false;
  const t = Date.parse(a.pubblicato_il);
  return Number.isFinite(t) && Date.now() - t > maxGiorni * 86400_000;
}

/** Titolo normalizzato per riconoscere gli annunci duplicati o ripubblicati. */
export function chiaveTitolo(titolo: string): string {
  return normT(titolo).trim().split(" ").filter((p) => p.length > 1).join(" ");
}

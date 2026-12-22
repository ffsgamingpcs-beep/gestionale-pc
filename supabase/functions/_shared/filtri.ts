// Logica di filtro delle offerte, condivisa e testabile senza rete.

export interface Ricerca {
  id: number;
  nome: string;
  query: string;
  escludi: string[];
  prezzo_max: number;
  prezzo_rif: number;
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
}

/** Ritorna { totale, sconto_pct } se l'annuncio è un'offerta valida, altrimenti null.
 *  Decide solo il prezzo massimo della ricerca: in automatico il database lo tiene a
 *  "riferimento meno sconto_minimo_percento", in manuale è quello scelto dall'utente. */
/** true se il titolo contiene una parola esclusa (globale o della ricerca).
 *  Parole intere, così "ti" scarta "3060 ti" ma non "titanium"; "so-dimm" vale come "so dimm". */
export function escluso(titolo: string, r: Ricerca, imp: Impostazioni): boolean {
  const norm = (t: string) => " " + t.toLowerCase().replace(/[^a-z0-9.à-ù]+/g, " ").trim() + " ";
  const t = norm(titolo);
  return [...(imp.parole_escluse_globali ?? []), ...(r.escludi ?? [])].map(norm).some((w) => w.trim() !== "" && t.includes(w));
}

export function valuta(a: Annuncio, r: Ricerca, imp: Impostazioni): { totale: number; sconto_pct: number } | null {
  if (escluso(a.titolo, r, imp)) return null;
  const totale = a.prezzo + (a.spedizione ?? 0);
  if (totale > Number(r.prezzo_max)) return null;
  // sotto il 40% del riferimento è quasi sempre un accessorio, una scatola o un pezzo rotto;
  // non vale per le aste, che partono basse e salgono
  if (a.tipo !== "asta" && totale < Number(r.prezzo_rif) * 0.4) return null;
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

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
export function valuta(a: Annuncio, r: Ricerca, imp: Impostazioni): { totale: number; sconto_pct: number } | null {
  // parole intere, così "ti" scarta "3060 ti" ma non "titanium"; "so-dimm" vale come "so dimm"
  const norm = (t: string) => " " + t.toLowerCase().replace(/[^a-z0-9.à-ù]+/g, " ").trim() + " ";
  const titolo = norm(a.titolo);
  const escluse = [...(imp.parole_escluse_globali ?? []), ...(r.escludi ?? [])].map(norm);
  for (const w of escluse) {
    if (w.trim() && titolo.includes(w)) return null;
  }
  const totale = a.prezzo + (a.spedizione ?? 0);
  if (totale > Number(r.prezzo_max)) return null;
  // sotto il 40% del riferimento è quasi sempre un accessorio, una scatola o un pezzo rotto;
  // non vale per le aste, che partono basse e salgono
  if (a.tipo !== "asta" && totale < Number(r.prezzo_rif) * 0.4) return null;
  const sconto = Number(r.prezzo_rif) > 0 ? (1 - totale / Number(r.prezzo_rif)) * 100 : 0;
  return { totale: Math.round(totale * 100) / 100, sconto_pct: Math.round(sconto * 10) / 10 };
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

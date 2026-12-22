import { strict as assert } from "node:assert";
import { daEbay, valuta } from "./filtri.ts";

const imp = { sconto_minimo_percento: 15, includi_aste: false, parole_escluse_globali: ["per ricambi", "rotta"] };
const r = { id: 1, nome: "RTX 3080", query: "rtx 3080", escludi: ["ti"], prezzo_max: 330, prezzo_rif: 390 };
const base = { fonte: "ebay", id_esterno: "1", condizione: "", tipo: "", venditore: "", luogo: "", url: "" };

assert.deepEqual(valuta({ ...base, titolo: "RTX 3080 10GB", prezzo: 300, spedizione: 10 }, r, imp), { totale: 310, sconto_pct: 20.5 });
assert.equal(valuta({ ...base, titolo: "RTX 3080 Ti", prezzo: 200, spedizione: 0 }, r, imp), null);
assert.equal(valuta({ ...base, titolo: "RTX 3080 per ricambi", prezzo: 100, spedizione: 0 }, r, imp), null);
assert.equal(valuta({ ...base, titolo: "RTX 3080", prezzo: 325, spedizione: 10 }, r, imp), null); // sopra prezzo_max
assert.notEqual(valuta({ ...base, titolo: "RTX 3080 Titanium edition", prezzo: 200, spedizione: 0 }, r, imp), null);

const a = daEbay({ itemId: "v1|9|0", title: "X", price: { value: "50.00" }, currentBidPrice: { value: "20" },
  buyingOptions: ["AUCTION"], shippingOptions: [{ shippingCost: { value: "5.5" } }], itemLocation: { city: "Roma", country: "IT" } });
assert.equal(a.prezzo, 20); assert.equal(a.spedizione, 5.5); assert.equal(a.tipo, "asta"); assert.equal(a.luogo, "Roma, IT");
console.log("tutti i test passati");
{
  const imp2 = { sconto_minimo_percento: 15, includi_aste: false, parole_escluse_globali: ["non testato"] };
  const r2 = { id: 1, nome: "x", query: "ddr5 16gb", escludi: ["so-dimm", "ti"], prezzo_max: 200, prezzo_rif: 220 };
  const a2 = (titolo: string) => ({ fonte: "ebay", id_esterno: "1", titolo, prezzo: 150, spedizione: 0, condizione: "", tipo: "", venditore: "", luogo: "", url: "" });
  if (valuta(a2("Kingston 16GB DDR5 SO-DIMM"), r2, imp2) !== null) throw new Error("so-dimm");
  if (valuta(a2("RAM 16GB DDR5 non testato"), r2, imp2) !== null) throw new Error("frase");
  if (valuta(a2("Corsair Vengeance titanium 16GB DDR5"), r2, imp2) === null) throw new Error("titanium");
  console.log("escluse ok");
}
{
  const imp3 = { sconto_minimo_percento: 15, includi_aste: true, parole_escluse_globali: [] };
  const r3 = { id: 1, nome: "x", query: "rtx 3080", escludi: [], prezzo_max: 340, prezzo_rif: 400 };
  const asta = daEbay({ itemId: "9", title: "RTX 3080", buyingOptions: ["AUCTION"], price: { value: "1" }, currentBidPrice: { value: "50" }, bidCount: 3, itemEndDate: "2026-12-23T10:00:00.000Z" });
  if (asta.scade_il !== "2026-12-23T10:00:00.000Z" || asta.num_offerte !== 3 || asta.prezzo !== 50) throw new Error("asta campi");
  if (valuta(asta, r3, imp3) === null) throw new Error("asta bassa scartata");
  if (valuta({ ...asta, tipo: "compralo subito" }, r3, imp3) !== null) throw new Error("soglia 40%");
  console.log("aste ok");
}
{
  const { medianaPulita } = await import("./filtri.ts");
  const m = medianaPulita([100, 110, 120, 130, 140, 900]);
  if (m.mediana !== 120 || m.usati !== 5 || m.quartile !== 110) throw new Error("mediana " + JSON.stringify(m));
  if (medianaPulita([]).mediana !== null) throw new Error("vuota");
  console.log("mediana ok");
}
{
  const { perRicambi } = await import("./filtri.ts");
  if (!perRicambi({ conditionId: "7000", condition: "Als Ersatzteil / defekt" })) throw new Error("7000");
  if (!perRicambi({ condition: "Per parti di ricambio o non funzionante" })) throw new Error("testo");
  if (perRicambi({ conditionId: "3000", condition: "Usato" })) throw new Error("usato");
  console.log("ricambi ok");
}
{
  const { varianteGiusta, paroleChiave } = await import("./filtri.ts");
  const v = (cap: string, p: string) => ({ itemId: cap, price: { value: p }, localizedAspects: [{ name: "Capacità di archiviazione", value: cap }] });
  const gruppo = [v("1 TB", "250"), v("2 TB", "400"), v("4 TB", "700")];
  if (varianteGiusta(gruppo, "ssd (nvme, m.2) 4tb")?.itemId !== "4 TB") throw new Error("4tb");
  if (varianteGiusta([v("1 TB", "250"), v("2 TB", "400")], "ssd (nvme, m.2) 4tb") !== null) throw new Error("manca 4tb");
  const colori = [{ itemId: "a", price: { value: "300" }, localizedAspects: [{ value: "Nero" }] }, { itemId: "b", price: { value: "280" }, localizedAspects: [{ value: "Bianco" }] }];
  if (varianteGiusta(colori, "rtx 3080")?.itemId !== "b") throw new Error("colori");
  if (JSON.stringify(paroleChiave("rx 9060 xt (16gb, 16)")) !== JSON.stringify([["9060"], ["16gb", "16"]])) throw new Error("chiavi " + JSON.stringify(paroleChiave("rx 9060 xt (16gb, 16)")));
  const ram = [{ itemId: "x", price: { value: "50" }, localizedAspects: [{ value: "16 GB" }, { value: "DDR4" }] }, { itemId: "y", price: { value: "90" }, localizedAspects: [{ value: "32 GB" }, { value: "DDR4" }] }];
  if (varianteGiusta(ram, "ddr4 32gb (sodimm, so-dimm)")?.itemId !== "y") throw new Error("ram");
  console.log("varianti ok");
}
{
  const { riconosciBundle } = await import("./filtri.ts");
  const R = (id: number, query: string, rif: number, escludi: string[] = []) => ({ id, nome: query, query, escludi, prezzo_rif: rif, prezzo_max: rif });
  const ric = [R(5, "ryzen 7 5700x3d", 225), R(10, "b550 (am4, scheda madre, asus, msi)", 55, ["per", "backplate"]), R(12, "ddr4 32gb (3200, 3600)", 215), R(3, "rtx 3080", 400, ["ti", "per"])];
  const imp = { parole_escluse_globali: [], includi_aste: true, sconto_minimo_percento: 10 };
  const b = riconosciBundle("Ryzen 7 5700X3D + MSI B550 Tomahawk + 32GB DDR4 3600", ric, imp);
  if (!b || !b.affidabile || b.rif_somma !== 495) throw new Error("bundle " + JSON.stringify(b));
  if (riconosciBundle("Backplate per B550 Ryzen 7 5700X3D", ric, imp)) throw new Error("compatibilità");
  if (riconosciBundle("PC gaming Ryzen 7 5700X3D + RTX 3080", ric, imp)) throw new Error("pc completo");
  if (riconosciBundle("Corsair DDR4 32GB (2x16GB) 3200", ric, imp)) throw new Error("kit ram");
  if (riconosciBundle("RTX 3080 + scatola originale", ric, imp)) throw new Error("scatola");
  const l = riconosciBundle("Lotto 2 RTX 3080", ric, imp);
  if (!l || l.affidabile || l.pezzi.length !== 2) throw new Error("lotto " + JSON.stringify(l));
  console.log("bundle ok");
}
{
  const { riconosciBundle } = await import("./filtri.ts");
  const ric = [{ id: 13, nome: "SSD 1TB", query: "ssd nvme 1tb", escludi: [], prezzo_rif: 135, prezzo_max: 122 }, { id: 21, nome: "DDR5 16GB", query: "ddr5 16gb", escludi: [], prezzo_rif: 220, prezzo_max: 198 }];
  const imp = { parole_escluse_globali: [], includi_aste: true, sconto_minimo_percento: 10 };
  for (const t of ["Intel 2280mm 660p Series 1TB M.2 NVMe Gen 4.0 x 4 SSD", "Timetec MS10 1TB NVMe PCIe serie M.2 SSD interno 35TTFP6PCIE-1TB", "LOTTO 1 G-SKILL 16GB DDR5 5600"])
    if (riconosciBundle(t, ric, imp)) throw new Error("falso lotto: " + t);
  console.log("falsi lotti ok");
}

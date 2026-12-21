// Prova la logica del builder presa direttamente da web/index.html.  Uso: node --test test/builder.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../web/index.html", import.meta.url), "utf8");
const codice = html.split("// === LOGICA BUILDER (inizio) ===")[1].split("// === LOGICA BUILDER (fine) ===")[0];
const { calcolaBuild, consigli, wattNecessari } = new Function(codice + "; return { calcolaBuild, consigli, wattNecessari };")();

let id = 0;
const m = (categoria, nome, valore_usato, extra = {}) => ({ id: ++id, categoria, nome, valore_usato, attivo: true, ...extra });
const modelli = [
  m("gpu", "RTX 4070 Super", 540, { consumo_w: 220 }),
  m("gpu", "RTX 3080", 390, { consumo_w: 320 }),
  m("cpu", "Ryzen 5 7600", 170, { socket: "AM5", consumo_w: 105 }),
  m("cpu", "Ryzen 7 5700X3D", 210, { socket: "AM4", consumo_w: 105 }),
  m("scheda_madre", "B650 ATX", 140, { socket: "AM5", memoria: "DDR5", formato: "ATX" }),
  m("scheda_madre", "B550M", 75, { socket: "AM4", memoria: "DDR4", formato: "mATX" }),
  m("ram", "DDR5 32GB", 140, { memoria: "DDR5" }),
  m("ram", "DDR4 32GB", 70, { memoria: "DDR4" }),
  m("ssd", "SSD 1TB", 140),
  m("alimentatore", "PSU 650W", 60, { potenza_w: 650 }),
  m("alimentatore", "PSU 750W", 90, { potenza_w: 750 }),
  m("case", "Case ATX", 50, { formato: "ATX" }),
  m("case", "Case mATX", 40, { formato: "mATX" }),
  m("dissipatore", "Torre", 25, { socket: "AM4 AM5 LGA1700" }),
];
const per = (nome) => modelli.find((x) => x.nome === nome).id;
const imp = { ricarico_pc_percento: 10, margine_minimo: 150 };

test("alimentatore: 3080 + 5700X3D basta un 650 W", () => {
  assert.equal(wattNecessari({ consumo_w: 105 }, { consumo_w: 320 }), 650);
  const build = calcolaBuild({ modelli, magazzino: [], offerte: [], ricerche: [], impostazioni: imp });
  const b = build.find((x) => x.nome === "RTX 3080 · Ryzen 7 5700X3D");
  assert.ok(b.pezzi.alimentatore.modello.potenza_w >= b.watt);
});

test("compatibilità: socket e tipo di RAM", () => {
  const build = calcolaBuild({ modelli, magazzino: [], offerte: [], ricerche: [], impostazioni: imp });
  for (const b of build) {
    assert.equal(b.pezzi.cpu.modello.socket, b.pezzi.scheda_madre.modello.socket);
    assert.equal(b.pezzi.ram.modello.memoria, b.pezzi.scheda_madre.modello.memoria);
  }
  assert.equal(build.length, 4); // 2 gpu x 2 piattaforme
});

test("magazzino completo: PC pronto con il margine giusto", () => {
  const magazzino = ["RTX 4070 Super", "Ryzen 5 7600", "B650 ATX", "DDR5 32GB", "SSD 1TB", "PSU 650W", "Case ATX", "Torre"]
    .map((n, i) => ({ id: 100 + i, modello_id: per(n), prezzo_pagato: 100, pc_id: null }));
  const { pronti } = consigli(calcolaBuild({ modelli, magazzino, offerte: [], ricerche: [], impostazioni: imp }));
  assert.equal(pronti.length, 1);
  const valore = 540 + 170 + 140 + 140 + 140 + 60 + 50 + 25;
  assert.equal(pronti[0].prezzoVendita, Math.round(valore * 1.1 / 10) * 10);
  assert.equal(pronti[0].margine, pronti[0].prezzoVendita - 800);
  assert.equal(pronti[0].daSpendere, 0);
});

test("offerta più economica del prezzo obiettivo viene usata, pezzi in un PC no", () => {
  const ricerche = [{ id: 1, modello_id: per("RTX 3080"), prezzo_max: 330 }];
  const offerte = [{ fonte: "ebay", id_esterno: "x", ricerca_id: 1, totale: 300, stato: "nuovo", url: "https://e" }];
  const magazzino = [
    { id: 1, modello_id: per("Ryzen 7 5700X3D"), prezzo_pagato: 150, pc_id: null },
    { id: 2, modello_id: per("RTX 4070 Super"), prezzo_pagato: 400, pc_id: 9 },
  ];
  const { daCompletare } = consigli(calcolaBuild({ modelli, magazzino, offerte, ricerche, impostazioni: imp }));
  const b = daCompletare.find((x) => x.pezzi.gpu.modello.nome === "RTX 3080");
  assert.equal(b.pezzi.gpu.tipo, "offerta");
  assert.equal(b.pezzi.gpu.costo, 300);
  assert.equal(b.pezzi.cpu.tipo, "magazzino");
  assert.ok(daCompletare.every((x) => x.pezzi.gpu.tipo !== "magazzino"));
});

test("build modificata a mano: segnala incompatibilità e pezzi mancanti", () => {
  const { valutaBuild } = new Function(codice + "; return { valutaBuild };")();
  const o = (nome, costo = 10) => ({ tipo: "da_cercare", modello: modelli.find((x) => x.nome === nome), costo });
  const b = valutaBuild({ gpu: o("RTX 3080"), cpu: o("Ryzen 7 5700X3D"), scheda_madre: o("B650 ATX"), ram: o("DDR4 32GB"), alimentatore: o("PSU 650W"), case: o("Case mATX") }, imp);
  assert.equal(b.problemi.length, 3); // socket, memoria, formato case (650 W bastano)
  assert.deepEqual(b.mancanti, ["ssd", "dissipatore"]);
  assert.equal(b.costo, 60);
});

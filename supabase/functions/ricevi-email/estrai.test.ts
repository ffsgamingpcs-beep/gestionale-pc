import { strict as assert } from "node:assert";
import { corrisponde, estraiCandidati, leggiPrezzo } from "./estrai.ts";

assert.equal(leggiPrezzo("Prezzo: 1.250 €"), 1250);
assert.equal(leggiPrezzo("€ 320"), 320);
assert.equal(leggiPrezzo("320,50 €"), 320.5);
assert.equal(corrisponde("Scheda video RTX 4070 Super 12GB", "rtx 4070 super"), true);
assert.equal(corrisponde("Ryzen 5 7600X box", "ryzen 5 (7600, 7600x)"), true);
assert.equal(corrisponde("Ryzen 5 5600", "ryzen 5 (7600, 7600x)"), false);
assert.equal(corrisponde("Samsung 990 PRO M.2 2TB", "ssd (nvme, m.2) 2tb"), false); // manca "ssd"
assert.equal(corrisponde("SSD Samsung M.2 2TB", "ssd (nvme, m.2) 2tb"), true);

const html = `<table><tr><td><a href="https://www.subito.it/informatica/rtx-3080-msi-milano-587654321.htm?utm=x"><img src="a.jpg"></a></td>
<td><a href="https://www.subito.it/informatica/rtx-3080-msi-milano-587654321.htm?utm=x">RTX 3080 MSI Gaming X</a><br>290&nbsp;&euro;<br>Milano</td></tr>
<tr><td><a href="https://www.subito.it/informatica/ryzen-7-roma-512345678.htm">Ryzen 7 5800X3D come nuovo 160 €</a></td></tr>
<a href="https://www.subito.it/preferenze/disiscriviti">Disiscriviti 0 €</a></table>`;
const c = estraiCandidati(html, "Subito <noreply@subito.it>");
assert.equal(c.length, 2);
assert.deepEqual(c.map((x) => [x.id_esterno, x.prezzo, x.titolo]), [["587654321", 290, "RTX 3080 MSI Gaming X"], ["512345678", 160, "Ryzen 7 5800X3D come nuovo"]]);
assert.equal(c[0].fonte, "subito");
console.log("tutti i test passati");

import { avvisoSubito } from "./estrai.ts";
const email = `<div>Prezzo (€)</div><div><mj-raw>fino a 100</mj-raw></div>
<a href="https://www.subito.it/annunci-italia/vendita/informatica/?kxconfid=u2p484vrw&amp;order=datedesc&amp;pe=100&amp;q=scheda+madre+B550&amp;utm_campaign=x&amp;utm_source=knocker" style="x" target="_blank">Vedi i nuovi annunci</a>`;
const av = avvisoSubito(email, "Scheda Madre B550 in Tutta Italia ha 1 nuovo annuncio per te")!;
assert.equal(av.testo, "scheda madre B550");
assert.equal(av.nuovi, 1);
assert.equal(av.prezzoMax, 100);
assert.equal(av.url, "https://www.subito.it/annunci-italia/vendita/informatica/?order=datedesc&pe=100&q=scheda+madre+B550");
assert.equal(avvisoSubito(email, "Ram Ddr5 in Tutta Italia ha 10+ nuovi annunci per te")!.nuovi, 10);
assert.equal(avvisoSubito(email, "526048 è il tuo codice di verifica"), null);
console.log("avviso subito ok");
assert.equal(corrisponde("Playmobil astronave 3080 ricambio", "rtx 3080"), false);
assert.equal(corrisponde("MSI RTX3080 Gaming", "rtx 3080"), true);
assert.equal(corrisponde("Asrock RX 9060XT 8GB", "rx 9060 xt (8gb, 8)"), true);
assert.equal(corrisponde("Asus B550-F", "b550"), true);
console.log("corrisponde ok");
assert.equal(corrisponde("Seat Toledo alternatore 038903018RX LTA9060", "rx 9060"), false);
assert.equal(corrisponde("Sapphire RX9060 8GB", "rx 9060"), true);
assert.equal(corrisponde("Kingston 16GB DDR5 4800", "ddr5 16gb"), true);
console.log("sigle ok");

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

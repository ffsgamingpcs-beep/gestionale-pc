-- Nuovi componenti scelti da Francesco (24/12/2026). Riferimenti di partenza = stime, poi corretti con l'analisi eBay.
-- eBay resta spento sulle nuove ricerche finché non si verifica il limite giornaliero di chiamate (thread avvisi).
-- Catalogo del builder: si riusano i modelli già presenti (Ryzen 5 5600 / 5600X, B760, case ATX e mATX).
insert into modelli (categoria, nome, valore_usato, socket, memoria, formato, consumo_w, punteggio, attivo)
select * from (values
  ('cpu', 'Ryzen 7 5700X', 110, 'AM4', null, null, 65, 88, true),
  ('cpu', 'Ryzen 7 5800X', 120, 'AM4', null, null, 105, 90, true),
  ('cpu', 'Ryzen 5 9600X', 170, 'AM5', null, null, 65, 108, true),
  ('cpu', 'Ryzen 7 9700X', 230, 'AM5', null, null, 65, 115, true),
  ('gpu', 'RTX 5070', 480, null, null, null, 250, 120, true),
  ('gpu', 'RTX 4070 Ti', 560, null, null, null, 285, 112, true),
  ('gpu', 'RTX 4070 Ti Super', 650, null, null, null, 285, 122, true),
  ('gpu', 'RX 9070 XT', 620, null, null, null, 304, 140, true),
  ('scheda_madre', 'Scheda madre Z690 (ATX)', 110, 'LGA1700', 'DDR5', 'ATX', null, null, true),
  ('scheda_madre', 'Scheda madre Z790 (ATX)', 140, 'LGA1700', 'DDR5', 'ATX', null, null, true)
) as v(categoria, nome, valore_usato, socket, memoria, formato, consumo_w, punteggio, attivo)
where not exists (select 1 from modelli m where m.nome = v.nome);

with nuove(nome, categoria, query, escludi, rif, modello) as (values
  ('Ryzen 5 5600', 'cpu', 'ryzen 5 5600', array['pc','notebook','rx','xt','5600x','5600g','5600x3d','5600xt','5600gt'], 85, 'Ryzen 5 5600'),
  ('Ryzen 5 5600X', 'cpu', 'ryzen 5 5600x', array['pc','notebook','rx','xt','5600x3d','5600xt'], 85, 'Ryzen 5 5600X'),
  ('Ryzen 7 5700X', 'cpu', 'ryzen 7 5700x', array['pc','notebook','5700x3d','5700g','5800x','5800x3d'], 110, 'Ryzen 7 5700X'),
  ('Ryzen 7 5800X', 'cpu', 'ryzen 7 5800x', array['pc','notebook','5800x3d','5700x','5700x3d','5800xt'], 120, 'Ryzen 7 5800X'),
  ('Ryzen 5 9600X', 'cpu', 'ryzen 5 9600x', array['pc','notebook','9600x3d','9700x'], 170, 'Ryzen 5 9600X'),
  ('Ryzen 7 9700X', 'cpu', 'ryzen 7 9700x', array['pc','notebook','9800x3d','9600x'], 230, 'Ryzen 7 9700X'),
  ('RTX 5070', 'gpu', 'rtx 5070', array['ti','laptop','notebook','per'], 480, 'RTX 5070'),
  ('RTX 4070 Ti', 'gpu', 'rtx 4070 ti', array['super','laptop','notebook','per'], 560, 'RTX 4070 Ti'),
  ('RTX 4070 Ti Super', 'gpu', 'rtx 4070 ti super', array['laptop','notebook','per'], 650, 'RTX 4070 Ti Super'),
  ('RX 9070 XT', 'gpu', 'rx 9070 xt', array['gre','laptop','notebook','per'], 620, 'RX 9070 XT'),
  ('Scheda madre B760', 'scheda_madre', 'b760 (lga1700, scheda madre, motherboard, mainboard, asus, msi, gigabyte, asrock)',
    array['pc','completo','bundle','per','mascherina','backplate','backplane','piastra','guida','manuale','antenna','adattatore'], 95, 'Scheda madre B760 DDR5 (ATX)'),
  ('Scheda madre Z690', 'scheda_madre', 'z690 (lga1700, scheda madre, motherboard, mainboard, asus, msi, gigabyte, asrock)',
    array['pc','completo','bundle','per','mascherina','backplate','backplane','piastra','guida','manuale','antenna','adattatore'], 110, 'Scheda madre Z690 (ATX)'),
  ('Scheda madre Z790', 'scheda_madre', 'z790 (lga1700, scheda madre, motherboard, mainboard, asus, msi, gigabyte, asrock)',
    array['pc','completo','bundle','per','mascherina','backplate','backplane','piastra','guida','manuale','antenna','adattatore'], 140, 'Scheda madre Z790 (ATX)'),
  ('Case ATX', 'case', 'case pc atx',
    array['matx','micro','itx','mini','iphone','samsung','cover','custodia','ssd','hdd','nvme','esterno','ventola','ventole','telefono','tablet'], 40, 'Case ATX mid tower'),
  ('Case mATX', 'case', 'case pc (matx, micro atx)',
    array['itx','mini','iphone','samsung','cover','custodia','ssd','hdd','nvme','esterno','ventola','ventole','telefono','tablet'], 30, 'Case mATX')
)
insert into ricerche (nome, categoria, query, escludi, prezzo_rif, modello_id, scarta_sotto_pct, ebay_attivo)
select n.nome, n.categoria, n.query, n.escludi, n.rif, (select id from modelli m where m.nome = n.modello limit 1), 55, false
from nuove n where not exists (select 1 from ricerche r where r.nome = n.nome);

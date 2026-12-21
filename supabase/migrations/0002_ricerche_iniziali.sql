-- Ricerche iniziali (prezzi = stime da verificare)
insert into ricerche (nome,categoria,query,escludi,prezzo_max,prezzo_rif) values
  ('RTX 4070 Super','gpu','rtx 4070 super',array['ti','laptop','notebook']::text[],470,540),
  ('RTX 4070','gpu','rtx 4070',array['super','ti','laptop','notebook']::text[],400,460),
  ('RTX 3080','gpu','rtx 3080',array['ti','laptop','notebook']::text[],330,390),
  ('RX 7800 XT','gpu','rx 7800 xt',array['laptop']::text[],360,420),
  ('Ryzen 7 5700X3D / 5800X3D','cpu','ryzen 7 (5700x3d, 5800x3d)',array['pc','notebook']::text[],170,210),
  ('Ryzen 5 7600 / 7600X','cpu','ryzen 5 (7600, 7600x)',array['pc','notebook','7600xt','rx']::text[],140,170),
  ('Ryzen 7 7700 / 7700X','cpu','ryzen 7 (7700, 7700x)',array['pc','notebook','rx']::text[],200,240),
  ('Intel i5-13600K / 14600K','cpu','i5 (13600k, 14600k, 13600kf, 14600kf)',array['pc','notebook']::text[],180,220),
  ('Scheda madre B650','scheda_madre','b650',array['pc','completo','bundle']::text[],110,140),
  ('Scheda madre B550','scheda_madre','b550',array['pc','completo','bundle']::text[],70,90),
  ('DDR5 32GB 6000','ram','ddr5 32gb 6000',array['sodimm','so-dimm','notebook','laptop']::text[],110,140),
  ('DDR4 32GB 3200/3600','ram','ddr4 32gb (3200, 3600)',array['sodimm','so-dimm','notebook','laptop']::text[],55,70),
  ('SSD NVMe 1TB','ssd','ssd nvme 1tb',array['esterno','case','adattatore']::text[],50,65),
  ('Alimentatore 750-850W Gold','alimentatore','alimentatore (750w, 850w) gold',array[]::text[],70,90);
update impostazioni set sconto_minimo_percento=15, includi_aste=false, parole_escluse_globali=array['rotto','rotta','guasto','guasta','non funzionante','per ricambi','difettosa','solo scatola','scatola vuota','box vuota','dissipatore','waterblock','staffa','cerco','permuto','mining']::text[] where id=1;

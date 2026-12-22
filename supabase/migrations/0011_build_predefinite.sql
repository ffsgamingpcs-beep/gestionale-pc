-- Build predefinite di partenza (Francesco le può modificare, aggiungere o eliminare dalla pagina Builder)
insert into build_salvate (nome, pezzi)
select b.nome, (select jsonb_object_agg(m.categoria, m.id) from modelli m where m.nome = any(b.pezzi))
from (values
  ('Gaming 1440p AM5 · RTX 4070 Super', array['RTX 4070 Super','Ryzen 5 7600 / 7600X','Scheda madre B650 (ATX)','DDR5 32GB 6000','SSD NVMe 1TB','Alimentatore 650W Gold','Case ATX mid tower','Dissipatore ad aria a torre']),
  ('Gaming 1440p AM5 · RX 9070', array['RX 9070','Ryzen 5 7600 / 7600X','Scheda madre B650M (mATX)','DDR5 32GB 6000','SSD NVMe 1TB','Alimentatore 650W Gold','Case ATX mid tower','Dissipatore ad aria a torre']),
  ('AM4 X3D · RTX 4070', array['RTX 4070','Ryzen 7 5700X3D / 5800X3D','Scheda madre B550 (ATX)','DDR4 32GB 3200/3600','SSD NVMe 1TB','Alimentatore 650W Gold','Case ATX mid tower','Dissipatore ad aria a torre']),
  ('Intel · RX 7800 XT', array['RX 7800 XT','Intel i5-13600K / 14600K','Scheda madre B760 DDR5 (ATX)','DDR5 32GB 6000','SSD NVMe 1TB','Alimentatore 750-850W Gold','Case ATX mid tower','Dissipatore ad aria a torre']),
  ('Entry 1080p · RX 9060 XT', array['RX 9060 XT','Ryzen 5 5600 / 5600X','Scheda madre B550M (mATX)','DDR4 32GB 3200/3600','SSD NVMe 1TB','Alimentatore 650W Gold','Case mATX','Dissipatore ad aria a torre'])
) as b(nome, pezzi);

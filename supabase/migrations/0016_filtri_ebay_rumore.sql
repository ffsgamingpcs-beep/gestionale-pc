-- Prima ricerca eBay: molti risultati fuori tema (ricambi auto, scatole, alimentatori, pezzi non funzionanti).
update impostazioni set parole_escluse_globali = (
  select array_agg(distinct w) from unnest(parole_escluse_globali || array[
    'difettoso','non funziona','not working','non rilevabile','non testato','senza scheda',
    'alimentatore','caricabatterie','cavo','chip','for','leggi'
  ]) w
) where id = 1;

-- Schede madri: "b550"/"b650" da soli trovano anche cartoline e ricambi auto.
update ricerche set query = 'b550 (am4, scheda madre, motherboard, mainboard, asus, msi, gigabyte, asrock)' where id = 10;
update ricerche set query = 'b650 (am5, scheda madre, motherboard, mainboard, asus, msi, gigabyte, asrock)' where id = 9;
-- Inserzioni "multi-modello" (3700X ... 5700X3D) non sono un 5700X3D
update ricerche set escludi = escludi || array['3700x','5700g','5700x 5800x'] where id = 5;
-- Accessori "per RTX ..." sulle schede video
update ricerche set escludi = escludi || array['per'] where id in (1,2,3,4,17,18,19,20,26);
-- Accessori delle schede madri (mascherine I/O, manuali, antenne)
update ricerche set escludi = escludi || array['per','mascherina','backplate','backplane','piastra','guida','manuale','antenna','adattatore'] where id in (9,10);

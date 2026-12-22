-- Francesco (22/12): riferimento automatico = mediana in vendita meno 15% (prima 2,5%)
alter table impostazioni alter column rif_sotto_media_pct set default 15;
update impostazioni set rif_sotto_media_pct = 15 where id = 1;

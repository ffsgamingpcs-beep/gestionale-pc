-- Sezione Aste del gestionale: scadenza e numero di offerte delle aste eBay.
alter table annunci add column if not exists scade_il timestamptz;
alter table annunci add column if not exists num_offerte int;
create index if not exists annunci_aste_scadenza on annunci (scade_il) where tipo = 'asta';
-- Francesco ha chiesto la sezione aste: controlla-ebay fa un giro solo aste (da quella che finisce prima)
update impostazioni set includi_aste = true where id = 1;
-- Aste "per ricambi/riparazione" (non funzionanti)
update impostazioni set parole_escluse_globali = (
  select array_agg(distinct w) from unnest(parole_escluse_globali || array['ricambi','riparazione']) w
) where id = 1;

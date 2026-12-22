-- Cerca su Subito/FB/Vinted: prezzo massimo automatico = riferimento + questa percentuale (scelta di Francesco: parte da 0)
alter table impostazioni add column if not exists cerca_sopra_rif_pct numeric not null default 0 check (cerca_sopra_rif_pct between -50 and 100);

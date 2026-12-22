-- Proposte di riferimento: fatte da Claude nel browser ('claude') o calcolate ogni settimana dal server sugli annunci eBay attivi ('server').
-- rif_applicato: il valore che Francesco ha davvero applicato (può correggere la proposta prima di applicarla).
alter table analisi_prezzi
  add column origine text not null default 'claude' check (origine in ('claude','server')),
  add column rif_applicato numeric(10,2);

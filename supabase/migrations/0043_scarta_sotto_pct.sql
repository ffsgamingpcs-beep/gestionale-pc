-- Limite di scarto per componente, scelto da Francesco nella pagina Ricerche (24/12/2026):
-- gli annunci a prezzo fisso sotto questa % del riferimento sono scartati (quasi sempre accessori o pezzi rotti).
-- Prima era fisso al 40%. Non vale per le aste.
alter table public.ricerche add column if not exists scarta_sotto_pct numeric not null default 40
  check (scarta_sotto_pct between 0 and 95);

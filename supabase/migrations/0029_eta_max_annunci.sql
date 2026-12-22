-- Analisi prezzi: gli annunci pubblicati da più di N giorni non entrano nella media (Francesco 22/12: 60, modificabile).
-- Le offerte non cambiano: gli annunci vecchi restano visibili.
alter table public.impostazioni add column if not exists eta_max_annunci_giorni integer not null default 60
  check (eta_max_annunci_giorni between 1 and 3650);
comment on column public.impostazioni.eta_max_annunci_giorni is 'Analisi prezzi: gli annunci pubblicati da più giorni di così non entrano nella media (le offerte non cambiano)';

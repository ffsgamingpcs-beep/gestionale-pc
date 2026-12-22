-- Proposta settimanale del riferimento = mediana degli annunci usati in vendita meno questa percentuale
-- (chiesto da Francesco il 22/12, prima era il primo quartile). Modificabile dal gestionale.
alter table public.impostazioni add column if not exists rif_sotto_media_pct numeric not null default 2.5
  check (rif_sotto_media_pct >= 0 and rif_sotto_media_pct <= 50);
comment on column public.impostazioni.rif_sotto_media_pct is 'Proposta del riferimento = mediana degli annunci usati in vendita meno questa percentuale';

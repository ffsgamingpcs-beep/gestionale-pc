-- Applicazione automatica dei riferimenti (job settimanale) entro limiti scelti da Francesco,
-- e registro di ogni cambio con valore precedente per poter tornare indietro.
alter table public.impostazioni
  add column if not exists auto_rif_attiva boolean not null default true,
  add column if not exists auto_rif_min_annunci int not null default 10,
  add column if not exists auto_rif_max_variazione numeric(5,2) not null default 10;

alter table public.analisi_prezzi
  add column if not exists applicata_da text check (applicata_da in ('auto','francesco','codice')),
  add column if not exists applicata_il timestamptz,
  add column if not exists valore_builder_prima numeric(10,2);

alter table public.analisi_prezzi drop constraint if exists analisi_prezzi_stato_check;
alter table public.analisi_prezzi add constraint analisi_prezzi_stato_check
  check (stato in ('proposta','applicata','scartata','annullata'));

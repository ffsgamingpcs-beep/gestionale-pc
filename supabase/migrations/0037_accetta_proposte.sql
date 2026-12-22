-- eBay "Da trattare" (22/12, Francesco): controlla-ebay salva anche gli annunci a prezzo fisso tra il massimo consigliato
-- e il riferimento + impostazioni.cerca_sopra_rif_pct. Qui si segna se il venditore accetta proposte d'acquisto.
alter table public.annunci add column if not exists accetta_proposte boolean not null default false;
comment on column public.annunci.accetta_proposte is 'eBay: il venditore accetta proposte d''acquisto (BEST_OFFER)';

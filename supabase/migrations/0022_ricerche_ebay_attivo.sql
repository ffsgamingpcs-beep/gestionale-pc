-- Scelta dalla pagina Offerte: per quali componenti raccogliere offerte e aste da eBay.
-- Indipendente da "attiva", dalla pausa della ricerca di mercato e dalle email di Subito.
alter table public.ricerche add column if not exists ebay_attivo boolean not null default true;

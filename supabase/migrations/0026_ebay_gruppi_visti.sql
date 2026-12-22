-- Inserzioni eBay con varianti già valutate per una ricerca ("gruppo|ricerca"): per 24 ore non si rileggono (limite giornaliero di chiamate eBay).
create table if not exists public.ebay_gruppi_visti (
  gruppo text primary key,
  visto_il timestamptz not null default now()
);
alter table public.ebay_gruppi_visti enable row level security;  -- nessuna policy: solo il server
revoke all on public.ebay_gruppi_visti from anon, authenticated;
grant all on public.ebay_gruppi_visti to service_role;

-- Storico delle ricerche fatte dalla pagina Cerca (richieste a Claude e ricerche eBay dal server)
create table if not exists storico_ricerche (
  id bigint generated always as identity primary key,
  creata_il timestamptz not null default now(),
  origine text not null check (origine in ('claude', 'ebay')),
  voci jsonb not null default '[]',
  stato text not null default 'inviata' check (stato in ('inviata', 'completata', 'errore')),
  trovati int,
  nuovi int,
  esito jsonb,
  note text,
  completata_il timestamptz
);
alter table storico_ricerche enable row level security;
create policy "solo autorizzati" on storico_ricerche for all to authenticated using ((select autorizzato())) with check ((select autorizzato()));
grant select, insert, update, delete on storico_ricerche to authenticated;
grant all on storico_ricerche to service_role;
revoke all on storico_ricerche from anon;

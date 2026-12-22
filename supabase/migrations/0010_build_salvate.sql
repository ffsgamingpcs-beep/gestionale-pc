-- Build personalizzate di Francesco: per ogni categoria il modello scelto ({"gpu": 1, "cpu": 12, ...})
create table build_salvate (
  id         bigint generated always as identity primary key,
  nome       text not null,
  pezzi      jsonb not null default '{}'::jsonb,
  creata_il  timestamptz not null default now()
);
alter table build_salvate enable row level security;
create policy "utente autenticato" on build_salvate for all to authenticated using (true) with check (true);
grant select, insert, update, delete on build_salvate to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

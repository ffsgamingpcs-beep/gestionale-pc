-- Ricerche salvate su Subito (con avviso email) nell'account di Francesco: le tiene aggiornate Claude
-- (il gestionale non può leggere Subito). Una riga per ricerca salvata; ricerca_ids = componenti coperti.
create table if not exists ricerche_subito (
  id bigint generated always as identity primary key,
  nome text not null,
  url text,
  prezzo_max numeric,
  prezzo_min numeric,
  zona text,
  ricerca_ids int[] not null default '{}',
  note text,
  aggiornata_il timestamptz not null default now()
);
alter table ricerche_subito enable row level security;
create policy "solo autorizzati" on ricerche_subito for all to authenticated using ((select autorizzato())) with check ((select autorizzato()));
grant select, insert, update, delete on ricerche_subito to authenticated;
grant all on ricerche_subito to service_role;
revoke all on ricerche_subito from anon;

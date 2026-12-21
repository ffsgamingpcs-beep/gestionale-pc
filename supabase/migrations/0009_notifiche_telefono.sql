-- Notifiche di Vinted e Facebook inoltrate dal telefono Android (MacroDroid)
create table notifiche_telefono (
  id           bigint generated always as identity primary key,
  app          text,
  titolo       text,
  testo        text,
  ricevuta_il  timestamptz not null default now(),
  esito        text
);
alter table notifiche_telefono enable row level security;
create policy "utente autenticato" on notifiche_telefono for select to authenticated using (true);
grant select on notifiche_telefono to authenticated;
grant select, insert, update, delete on notifiche_telefono to service_role;
grant usage, select on all sequences in schema public to service_role;
insert into segreti_interni (nome, valore) values ('telefono', replace(gen_random_uuid()::text, '-', ''));

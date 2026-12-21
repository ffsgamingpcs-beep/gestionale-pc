-- Email di avviso (Subito, Facebook...) inoltrate dallo script Google della Gmail aziendale
create table email_avvisi (
  id           text primary key,
  mittente     text,
  oggetto      text,
  ricevuta_il  timestamptz,
  html         text,
  candidati    int,
  offerte      int,
  salvata_il   timestamptz not null default now()
);
alter table email_avvisi enable row level security;
create policy "utente autenticato" on email_avvisi for select to authenticated using (true);
grant select on email_avvisi to authenticated;
grant select, insert, update, delete on email_avvisi to service_role;
insert into segreti_interni (nome, valore) values ('email', replace(gen_random_uuid()::text, '-', ''));

-- Ricerche di mercato fatte da Claude su richiesta di Francesco (eBay usato, Subito, Amazon nuovo).
-- Il riferimento proposto si applica alla ricerca solo quando Francesco preme "Applica" nel gestionale.
create table analisi_prezzi (
  id                 bigint generated always as identity primary key,
  ricerca_id         bigint not null references ricerche(id) on delete cascade,
  creata_il          timestamptz not null default now(),
  ebay_venduti       numeric(10,2),   -- mediana dei venduti eBay (usato), spedizione inclusa
  ebay_venduti_n     int,
  ebay_in_vendita    numeric(10,2),   -- mediana delle inserzioni eBay attive (usato)
  ebay_in_vendita_n  int,
  subito             numeric(10,2),   -- mediana dei prezzi richiesti su Subito
  subito_n           int,
  amazon_nuovo       numeric(10,2),   -- prezzo del nuovo più basso: fa da tetto, non è usato
  rif_attuale        numeric(10,2),
  rif_proposto       numeric(10,2) not null,
  fonti              jsonb not null default '[]'::jsonb,  -- [{"sito":"ebay","url":"..."}]
  note               text,
  stato              text not null default 'proposta' check (stato in ('proposta','applicata','scartata'))
);
create index analisi_prezzi_ricerca on analisi_prezzi (ricerca_id, creata_il desc);
alter table analisi_prezzi enable row level security;
create policy "utente autenticato" on analisi_prezzi for all to authenticated using (true) with check (true);
grant select, insert, update, delete on analisi_prezzi to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

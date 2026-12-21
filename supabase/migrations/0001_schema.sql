-- Struttura iniziale del database del gestionale (Supabase / Postgres)

-- Ricerche da monitorare (sostituisce config.yaml)
create table ricerche (
  id            bigint generated always as identity primary key,
  nome          text not null,
  categoria     text not null check (categoria in ('gpu','cpu','scheda_madre','ram','ssd','alimentatore','case','dissipatore','altro')),
  query         text not null,
  escludi       text[] not null default '{}',
  prezzo_max    numeric(10,2) not null,
  prezzo_rif    numeric(10,2) not null,
  attiva        boolean not null default true,
  creata_il     timestamptz not null default now()
);

-- Impostazioni globali (una sola riga)
create table impostazioni (
  id                       int primary key default 1 check (id = 1),
  sconto_minimo_percento   numeric(5,2) not null default 15,
  includi_aste             boolean not null default false,
  parole_escluse_globali   text[] not null default '{}'
);
insert into impostazioni (id) values (1);

-- Annunci trovati (eBay via API, altri siti via email di avviso)
create table annunci (
  fonte        text not null,                 -- ebay, subito, vinted, facebook, amazon
  id_esterno   text not null,
  ricerca_id   bigint references ricerche(id) on delete set null,
  titolo       text not null,
  prezzo       numeric(10,2),
  spedizione   numeric(10,2),
  totale       numeric(10,2),
  sconto_pct   numeric(5,2),
  condizione   text,
  tipo         text,                          -- asta / compralo subito
  venditore    text,
  luogo        text,
  url          text,
  trovato_il   timestamptz not null default now(),
  notificato   boolean not null default false,
  stato        text not null default 'nuovo' check (stato in ('nuovo','interessante','comprato','scartato')),
  primary key (fonte, id_esterno)
);
create index annunci_trovato_il on annunci (trovato_il desc);

-- PC assemblati (definita prima di componenti per il riferimento)
create table pc (
  id              bigint generated always as identity primary key,
  nome            text not null,
  stato           text not null default 'in_progetto' check (stato in ('in_progetto','assemblato','in_vendita','venduto')),
  prezzo_vendita  numeric(10,2),
  venduto_il      date,
  note            text,
  creato_il       timestamptz not null default now()
);

-- Componenti acquistati (magazzino)
create table componenti (
  id              bigint generated always as identity primary key,
  categoria       text not null,
  modello         text not null,
  prezzo_pagato   numeric(10,2) not null,
  acquistato_il   date not null default current_date,
  fonte           text,
  annuncio_fonte  text,
  annuncio_id     text,
  condizione      text,
  testato         boolean not null default false,
  pc_id           bigint references pc(id) on delete set null,
  note            text,
  foreign key (annuncio_fonte, annuncio_id) references annunci(fonte, id_esterno) on delete set null
);

-- Sicurezza: tutto chiuso, accesso solo da utenti autenticati (solo Francesco)
alter table ricerche     enable row level security;
alter table impostazioni enable row level security;
alter table annunci      enable row level security;
alter table pc           enable row level security;
alter table componenti   enable row level security;
create policy "utente autenticato" on ricerche     for all to authenticated using (true) with check (true);
create policy "utente autenticato" on impostazioni for all to authenticated using (true) with check (true);
create policy "utente autenticato" on annunci      for all to authenticated using (true) with check (true);
create policy "utente autenticato" on pc           for all to authenticated using (true) with check (true);
create policy "utente autenticato" on componenti   for all to authenticated using (true) with check (true);

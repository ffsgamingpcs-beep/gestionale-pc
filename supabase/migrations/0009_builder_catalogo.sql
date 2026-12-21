-- Builder: catalogo dei modelli con le specifiche che servono per la compatibilità.
-- Valori usato e punteggi sono stime di Claude (dic 2026), da correggere nella pagina Builder.
create table modelli (
  id            bigint generated always as identity primary key,
  categoria     text not null check (categoria in ('gpu','cpu','scheda_madre','ram','ssd','alimentatore','case','dissipatore','altro')),
  nome          text not null unique,
  valore_usato  numeric(10,2) not null,   -- quanto vale sul mercato dell'usato (base del prezzo di vendita)
  socket        text,                     -- cpu e scheda madre: AM4, AM5, LGA1700. Dissipatore: elenco separato da spazi
  memoria       text,                     -- scheda madre e ram: DDR4 o DDR5
  formato       text,                     -- scheda madre: ATX, mATX, ITX. Case: il formato più grande che accetta
  consumo_w     int,                      -- cpu e gpu: consumo massimo indicativo
  potenza_w     int,                      -- alimentatore
  punteggio     int,                      -- cpu e gpu: prestazioni in gioco (RTX 4070 = 100, Ryzen 5 7600 = 100)
  attivo        boolean not null default true
);

alter table ricerche   add column modello_id bigint references modelli(id) on delete set null;
alter table componenti add column modello_id bigint references modelli(id) on delete set null;

alter table impostazioni
  add column budget_mensile        numeric(10,2) not null default 1000,
  add column ricarico_pc_percento  numeric(5,2)  not null default 10,   -- prezzo di vendita = somma valori usato + ricarico
  add column margine_minimo        numeric(10,2) not null default 150;

alter table modelli enable row level security;
create policy "utente autenticato" on modelli for all to authenticated using (true) with check (true);
grant select, insert, update, delete on modelli to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

insert into modelli (categoria, nome, valore_usato, socket, memoria, formato, consumo_w, potenza_w, punteggio) values
  ('gpu','RTX 4070 Super',540,null,null,null,220,null,115),
  ('gpu','RTX 4070',460,null,null,null,200,null,100),
  ('gpu','RTX 3080',390,null,null,null,320,null,98),
  ('gpu','RX 7800 XT',420,null,null,null,263,null,105),
  ('gpu','RTX 5060 Ti 16GB',400,null,null,null,180,null,85),
  ('gpu','RX 9060 XT',310,null,null,null,182,null,85),
  ('gpu','RX 9060',250,null,null,null,150,null,72),
  ('gpu','RX 9070',530,null,null,null,220,null,130),
  ('gpu','RTX 3070',260,null,null,null,220,null,78),
  ('cpu','Ryzen 7 5700X3D / 5800X3D',210,'AM4',null,null,105,null,100),
  ('cpu','Ryzen 5 5600 / 5600X',80,'AM4',null,null,65,null,82),
  ('cpu','Ryzen 5 7600 / 7600X',170,'AM5',null,null,105,null,100),
  ('cpu','Ryzen 7 7700 / 7700X',240,'AM5',null,null,105,null,108),
  ('cpu','Intel i5-12400F',90,'LGA1700',null,null,65,null,85),
  ('cpu','Intel i5-13600K / 14600K',220,'LGA1700',null,null,180,null,108),
  ('scheda_madre','Scheda madre B650 (ATX)',140,'AM5','DDR5','ATX',null,null,null),
  ('scheda_madre','Scheda madre B650M (mATX)',110,'AM5','DDR5','mATX',null,null,null),
  ('scheda_madre','Scheda madre B550 (ATX)',90,'AM4','DDR4','ATX',null,null,null),
  ('scheda_madre','Scheda madre B550M (mATX)',75,'AM4','DDR4','mATX',null,null,null),
  ('scheda_madre','Scheda madre B760M DDR4 (mATX)',90,'LGA1700','DDR4','mATX',null,null,null),
  ('scheda_madre','Scheda madre B760 DDR5 (ATX)',120,'LGA1700','DDR5','ATX',null,null,null),
  ('ram','DDR5 32GB 6000',140,null,'DDR5',null,null,null,null),
  ('ram','DDR5 16GB',70,null,'DDR5',null,null,null,null),
  ('ram','DDR4 32GB 3200/3600',70,null,'DDR4',null,null,null,null),
  ('ram','DDR4 16GB 3200',35,null,'DDR4',null,null,null,null),
  ('ssd','SSD NVMe 1TB',140,null,null,null,null,null,null),
  ('ssd','SSD M.2 2TB',115,null,null,null,null,null,null),
  ('alimentatore','Alimentatore 650W Gold',60,null,null,null,null,650,null),
  ('alimentatore','Alimentatore 750-850W Gold',90,null,null,null,null,750,null),
  ('case','Case ATX mid tower',50,null,null,'ATX',null,null,null),
  ('case','Case mATX',40,null,null,'mATX',null,null,null),
  ('dissipatore','Dissipatore ad aria a torre',25,'AM4 AM5 LGA1700',null,null,null,null,null);

-- Collega le ricerche esistenti ai modelli del catalogo (le offerte trovate entrano nel builder)
update ricerche r set modello_id = m.id from modelli m where
  (r.nome = m.nome)
  or (r.nome = 'Scheda madre B650' and m.nome = 'Scheda madre B650 (ATX)')
  or (r.nome = 'Scheda madre B550' and m.nome = 'Scheda madre B550 (ATX)');

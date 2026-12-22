-- Applicata il 22/12/2026 da un'altra chat di Francesco direttamente su Supabase
-- (versione 20261222062220): prezzo massimo Auto/Manuale, prezzi aggiornati,
-- RX 9060 XT divisa in 8/16 GB, interruttore notifiche Vinted/Facebook (spento).
-- Richiede le tabelle del builder (modelli, ricerche.modello_id).

alter table public.impostazioni
  add column if not exists notifiche_app_attive boolean not null default false;
update public.impostazioni set notifiche_app_attive = false where id = 1;

alter table public.ricerche
  add column if not exists prezzo_max_auto boolean not null default true;

create or replace function public.ricerche_calcola_prezzo_max()
returns trigger language plpgsql security definer set search_path = public as $$
declare pct numeric;
begin
  if tg_op = 'UPDATE'
     and new.prezzo_max is distinct from old.prezzo_max
     and new.prezzo_max_auto and old.prezzo_max_auto
     and new.prezzo_rif is not distinct from old.prezzo_rif then
    new.prezzo_max_auto := false;
  end if;
  if new.prezzo_max_auto then
    select sconto_minimo_percento into pct from public.impostazioni where id = 1;
    new.prezzo_max := round(new.prezzo_rif * (1 - coalesce(pct, 15) / 100));
  end if;
  return new;
end $$;

drop trigger if exists ricerche_prezzo_max on public.ricerche;
create trigger ricerche_prezzo_max
  before insert or update on public.ricerche
  for each row execute function public.ricerche_calcola_prezzo_max();

create or replace function public.impostazioni_ricalcola_prezzi()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.sconto_minimo_percento is distinct from old.sconto_minimo_percento then
    update public.ricerche set prezzo_rif = prezzo_rif where prezzo_max_auto;
  end if;
  return new;
end $$;

drop trigger if exists impostazioni_prezzi on public.impostazioni;
create trigger impostazioni_prezzi
  after update on public.impostazioni
  for each row execute function public.impostazioni_ricalcola_prezzi();

-- RX 9060 XT: 16 GB e 8 GB separate
update public.modelli set nome = 'RX 9060 XT 16GB' where id = 6;
insert into public.modelli (categoria, nome, valore_usato, consumo_w, punteggio, attivo)
select 'gpu', 'RX 9060 XT 8GB', 280, consumo_w, case when punteggio is null then null else round(punteggio * 0.9) end, true
from public.modelli where id = 6
on conflict (nome) do nothing;

update public.ricerche
   set nome = 'RX 9060 XT 16GB', query = 'rx 9060 xt (16gb, 16)', escludi = array_remove(escludi, '8gb')
 where id = 18;

insert into public.ricerche (nome, categoria, query, escludi, prezzo_rif, prezzo_max, attiva, modello_id, prezzo_max_auto)
select 'RX 9060 XT 8GB', 'gpu', 'rx 9060 xt (8gb, 8)', '{}', 280, 0, true, m.id, true
from public.modelli m
where m.nome = 'RX 9060 XT 8GB'
  and not exists (select 1 from public.ricerche where nome = 'RX 9060 XT 8GB');

update public.ricerche
   set escludi = (select array_agg(distinct x) from unnest(coalesce(escludi, '{}') || array['xt']) x)
 where id = 19;

-- prezzi di riferimento (usato, dicembre 2026); il trigger calcola il max a -15%
update public.ricerche r set prezzo_rif = v.rif, prezzo_max_auto = true
from (values
  (1, 600), (2, 510), (3, 400), (4, 480), (17, 520), (18, 400), (19, 260), (20, 560),
  (5, 220), (6, 150), (7, 180), (8, 200),
  (11, 380), (21, 220), (12, 180), (22, 280), (23, 140), (24, 160), (25, 75),
  (9, 95), (10, 85),
  (13, 100), (15, 190), (16, 380),
  (14, 65)
) as v(id, rif)
where r.id = v.id;

update public.modelli m set valore_usato = v.valore
from (values
  (1, 600), (2, 510), (3, 400), (4, 480), (5, 520), (6, 400), (7, 260), (8, 560), (9, 250),
  (10, 220), (11, 85), (12, 150), (13, 180), (14, 110), (15, 200),
  (22, 380), (23, 220), (24, 180), (25, 100),
  (16, 95), (17, 80), (18, 85), (19, 60), (20, 70), (21, 95), (33, 105),
  (26, 100), (27, 190),
  (28, 50), (29, 65), (30, 40), (31, 30), (32, 20)
) as v(id, valore)
where m.id = v.id;

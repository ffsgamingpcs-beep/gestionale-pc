-- Data in cui un annuncio diventa preferito (stato 'interessante'), per il punto del lunedì:
-- i preferiti da più di 21 giorni si propongono a Francesco da scartare (richiesta del 24/12/2026).
alter table annunci add column if not exists preferito_il timestamptz;

create or replace function segna_preferito() returns trigger language plpgsql as $$
begin
  if new.stato = 'interessante' then
    if tg_op = 'INSERT' or old.stato is distinct from 'interessante' then new.preferito_il := now(); end if;
  else
    new.preferito_il := null;
  end if;
  return new;
end $$;
drop trigger if exists annunci_segna_preferito on annunci;
create trigger annunci_segna_preferito before insert or update of stato on annunci
  for each row execute function segna_preferito();

-- Preferiti di adesso: la data vera non c'è, si parte da oggi
update annunci set preferito_il = now() where stato = 'interessante' and preferito_il is null;

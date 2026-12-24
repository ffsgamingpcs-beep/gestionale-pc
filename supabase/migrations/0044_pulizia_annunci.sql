-- Pulizia automatica delle offerte (richiesta di Francesco, 24/12/2026):
-- - gli annunci scartati si eliminano 24 ore dopo lo scarto (scartato_il);
-- - gli annunci da valutare pubblicati da più di 120 giorni si eliminano;
-- - mai gli interessanti, i contattati o i comprati.
-- Gli annunci eliminati finiscono in annunci_eliminati: un trigger impedisce che il controllo eBay
-- o una ricerca li reinseriscano come nuovi (e quindi che ripartano le notifiche).

alter table annunci add column if not exists scartato_il timestamptz;

-- Contattati rimasti scartati (prima della regola "contattato = interessante"): tornano interessanti
update annunci set stato = 'interessante' where contattato_il is not null and stato = 'scartato';
update annunci set scartato_il = now() where stato = 'scartato' and scartato_il is null;

create or replace function segna_scartato() returns trigger language plpgsql as $$
begin
  if new.stato = 'scartato' then
    if tg_op = 'INSERT' or old.stato is distinct from 'scartato' then new.scartato_il := now(); end if;
  else
    new.scartato_il := null;
  end if;
  return new;
end $$;
drop trigger if exists annunci_segna_scartato on annunci;
create trigger annunci_segna_scartato before insert or update of stato on annunci
  for each row execute function segna_scartato();

create table if not exists annunci_eliminati (
  fonte text not null,
  id_esterno text not null,
  eliminato_il timestamptz not null default now(),
  motivo text,
  primary key (fonte, id_esterno)
);
alter table annunci_eliminati enable row level security;
create policy "solo autorizzati" on annunci_eliminati for all to authenticated using ((select autorizzato())) with check ((select autorizzato()));
grant select, insert, update, delete on annunci_eliminati to authenticated;
grant all on annunci_eliminati to service_role;
revoke all on annunci_eliminati from anon;

-- Un annuncio già eliminato non rientra: l'inserimento viene saltato in silenzio (anche con upsert)
create or replace function blocca_eliminati() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from annunci_eliminati e where e.fonte = new.fonte and e.id_esterno = new.id_esterno) then
    return null;
  end if;
  return new;
end $$;
drop trigger if exists annunci_blocca_eliminati on annunci;
create trigger annunci_blocca_eliminati before insert on annunci
  for each row execute function blocca_eliminati();

create or replace function pulisci_annunci() returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with via as (
    delete from annunci a
    where a.contattato_il is null and (
      (a.stato = 'scartato' and a.scartato_il < now() - interval '24 hours')
      or (a.stato in ('nuovo', 'scartato') and a.pubblicato_il < now() - interval '120 days'))
    returning a.fonte, a.id_esterno,
      case when a.stato = 'scartato' and a.scartato_il < now() - interval '24 hours' then 'scartato da 24 ore' else 'più vecchio di 120 giorni' end as motivo
  )
  insert into annunci_eliminati (fonte, id_esterno, motivo) select fonte, id_esterno, motivo from via
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function pulisci_annunci() from public, anon, authenticated;

select cron.unschedule('pulisci-annunci') where exists (select 1 from cron.job where jobname = 'pulisci-annunci');
select cron.schedule('pulisci-annunci', '15 * * * *', 'select pulisci_annunci()');

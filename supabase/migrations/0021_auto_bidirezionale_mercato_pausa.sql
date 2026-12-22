-- In Auto riferimento e prezzo massimo si aggiornano a vicenda:
-- cambi il riferimento -> il massimo diventa riferimento meno la percentuale;
-- cambi il massimo -> il riferimento diventa massimo / (1 - percentuale). La ricerca resta in Auto.
-- A Manuale si passa solo dal selettore Modalità.
create or replace function public.ricerche_calcola_prezzo_max()
returns trigger language plpgsql security definer set search_path = public as $$
declare pct numeric;
begin
  if new.prezzo_max_auto then
    select coalesce(sconto_minimo_percento, 15) into pct from public.impostazioni where id = 1;
    pct := coalesce(pct, 15);
    if tg_op = 'UPDATE' and old.prezzo_max_auto
       and new.prezzo_max is distinct from old.prezzo_max
       and new.prezzo_rif is not distinct from old.prezzo_rif then
      new.prezzo_rif := round(new.prezzo_max / (1 - pct / 100));
    else
      new.prezzo_max := round(new.prezzo_rif * (1 - pct / 100));
    end if;
  end if;
  return new;
end $$;

-- Pausa nella pagina Ricerca di mercato (🚫): non tocca la ricerca delle offerte
alter table public.ricerche add column if not exists mercato_attivo boolean not null default true;

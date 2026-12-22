-- Applicazione automatica dei prezzi di riferimento proposti dal controllo settimanale (analisi-prezzi).
-- Tutto in una transazione; la chiama solo il server (service role).
-- Regole: auto_rif_attiva; almeno auto_rif_min_annunci annunci; variazione entro auto_rif_max_variazione %;
-- ricerca non in pausa (mercato_attivo) e in Auto (in Manuale decide Francesco);
-- deriva: sommando le applicazioni automatiche consecutive, il riferimento non si allontana più del
-- doppio del limite (es. 20%) dall'ultimo valore confermato da Francesco, altrimenti resta una proposta.
create or replace function public.applica_rif_auto(p_analisi bigint)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  a analisi_prezzi%rowtype;
  r ricerche%rowtype;
  imp impostazioni%rowtype;
  base numeric;
  ultima_conferma timestamptz;
  valore_prima numeric;
  prima7 numeric;
begin
  select * into a from analisi_prezzi where id = p_analisi for update;
  if not found or a.stato <> 'proposta' then return 'non è una proposta'; end if;
  select * into imp from impostazioni where id = 1;
  select * into r from ricerche where id = a.ricerca_id for update;
  if not coalesce(imp.auto_rif_attiva, false) then return 'applicazione automatica spenta'; end if;
  if r.mercato_attivo is false then return 'ricerca in pausa'; end if;
  if r.prezzo_max_auto is not true then return 'ricerca in Manuale: conferma tu'; end if;
  if coalesce(a.ebay_in_vendita_n, 0) < coalesce(imp.auto_rif_min_annunci, 10) then return 'pochi annunci'; end if;
  if a.rif_attuale is null or a.rif_attuale <= 0 or a.rif_proposto is null then return 'dati mancanti'; end if;
  if a.rif_proposto = a.rif_attuale then return 'nessuna variazione'; end if;
  if abs(a.rif_proposto - a.rif_attuale) / a.rif_attuale * 100 > coalesce(imp.auto_rif_max_variazione, 10) then
    return 'variazione oltre il limite';
  end if;

  -- deriva: valore di partenza = riferimento prima della prima applicazione automatica
  -- successiva all'ultima conferma di Francesco (o del codice incollato)
  select max(applicata_il) into ultima_conferma from analisi_prezzi
   where ricerca_id = r.id and stato = 'applicata' and applicata_da <> 'auto';
  select rif_attuale into base from analisi_prezzi
   where ricerca_id = r.id and stato = 'applicata' and applicata_da = 'auto'
     and (ultima_conferma is null or applicata_il > ultima_conferma)
   order by applicata_il asc limit 1;
  base := coalesce(base, a.rif_attuale);
  if abs(a.rif_proposto - base) / base * 100 > 2 * coalesce(imp.auto_rif_max_variazione, 10) then
    return 'troppe variazioni automatiche di fila: conferma tu';
  end if;
  -- analisi lanciate più volte (pulsante nel gestionale): nei 7 giorni i cambi automatici non si sommano
  -- oltre il limite; si confronta con il riferimento prima del primo cambio automatico della settimana
  select rif_attuale into prima7 from analisi_prezzi
   where ricerca_id = r.id and stato = 'applicata' and applicata_da = 'auto'
     and applicata_il > now() - interval '7 days'
   order by applicata_il asc limit 1;
  if prima7 is not null and prima7 > 0
     and abs(a.rif_proposto - prima7) / prima7 * 100 > coalesce(imp.auto_rif_max_variazione, 10) then
    return 'già cambiata in automatico questa settimana: conferma tu';
  end if;

  if r.modello_id is not null then
    select valore_usato into valore_prima from modelli where id = r.modello_id;
    update modelli set valore_usato = a.rif_proposto where id = r.modello_id;
  end if;
  update ricerche set prezzo_rif = a.rif_proposto where id = r.id;  -- in Auto il trigger ricalcola il massimo
  update analisi_prezzi
     set stato = 'applicata', applicata_da = 'auto', applicata_il = now(),
         rif_applicato = a.rif_proposto, valore_builder_prima = valore_prima
   where id = a.id;
  return 'applicata';
end $$;

revoke all on function public.applica_rif_auto(bigint) from public, anon, authenticated;
grant execute on function public.applica_rif_auto(bigint) to service_role;

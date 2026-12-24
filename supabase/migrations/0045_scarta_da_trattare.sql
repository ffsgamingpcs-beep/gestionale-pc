-- Francesco 24/12/2026: un annuncio "da trattare" (totale sopra ricerche.prezzo_max) che non accetta proposte va scartato,
-- anche se è tra i preferiti (interessante), contattato o un'asta ("toccali invece"). I comprati non si toccano mai.
-- eBay: vale annunci.accetta_proposte (aste: mai proposte, quindi conta l'offerta attuale sopra il massimo).
-- Subito/Facebook/Vinted: accetta_proposte false vuol dire "non si sa"; si scarta solo se l'annuncio dice prezzo fisso.
-- Gira ogni 10 minuti; la pulizia oraria (0044) poi elimina gli scartati dopo 24 ore.
create or replace function public.scarta_da_trattare() returns integer
language sql security definer set search_path = public as $$
  with x as (
    update annunci a set stato = 'scartato'
    from ricerche r
    where r.id = a.ricerca_id and a.stato in ('nuovo', 'interessante') and not a.bundle
      and a.totale is not null and a.totale > r.prezzo_max and a.accetta_proposte = false
      and (a.fonte = 'ebay' or a.condizione ~* 'non trattabil|prezzo fisso|no trattativ|non tratto')
    returning 1)
  select count(*)::int from x;
$$;
revoke all on function public.scarta_da_trattare() from public, anon, authenticated;
grant execute on function public.scarta_da_trattare() to service_role;
select cron.schedule('scarta-da-trattare', '*/10 * * * *', 'select public.scarta_da_trattare()');

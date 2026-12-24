-- Annunci eBay aperti senza data di pubblicazione (la ricerca non sempre la dà, o l'annuncio non ricompare nei risultati):
-- ogni ora limiti-ebay li rilegge con getItem e salva itemCreationDate, così valgono i limiti dei 60 e 120 giorni.
-- Spariti o esauriti diventano 'scartato' (solo 'nuovo' non contattati). Poche chiamate: solo le righe senza data.
select cron.schedule('completa-date-ebay', '35 * * * *', $$
  select net.http_post(
    url := 'https://rcappsvdyqqedyunybmp.supabase.co/functions/v1/limiti-ebay',
    headers := jsonb_build_object('x-cron-secret', (select valore from public.segreti_interni where nome = 'cron'), 'Content-Type', 'application/json'),
    body := '{"completa_date":true}'::jsonb, timeout_milliseconds := 120000)
$$);

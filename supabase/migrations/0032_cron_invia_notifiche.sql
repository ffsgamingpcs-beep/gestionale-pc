-- Notifiche push: invia-notifiche ogni 5 minuti (una sola notifica per tutte le offerte nuove)
select cron.schedule('invia-notifiche', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://rcappsvdyqqedyunybmp.supabase.co/functions/v1/invia-notifiche',
    headers := jsonb_build_object('x-cron-secret', (select valore from public.segreti_interni where nome = 'cron'), 'Content-Type', 'application/json'),
    body := '{}'::jsonb, timeout_milliseconds := 60000)
$$);

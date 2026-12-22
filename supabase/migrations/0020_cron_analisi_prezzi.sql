-- Proposta settimanale dei prezzi di riferimento (funzione analisi-prezzi): ogni lunedì alle 6:00 UTC.
select cron.schedule(
  'analisi-prezzi-settimanale',
  '0 6 * * 1',
  $$select net.http_post(
      url := 'https://rcappsvdyqqedyunybmp.supabase.co/functions/v1/analisi-prezzi',
      headers := jsonb_build_object('x-cron-secret', (select valore from public.segreti_interni where nome = 'cron'), 'Content-Type', 'application/json'),
      body := '{}'::jsonb,
      timeout_milliseconds := 120000
  )$$
);

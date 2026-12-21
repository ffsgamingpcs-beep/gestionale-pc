-- Controllo eBay ogni 10 minuti tramite pg_cron + pg_net
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Codice condiviso tra pg_cron e la Edge Function. RLS attiva e nessuna policy:
-- leggibile solo lato server (service role / postgres), mai dal browser.
create table segreti_interni (
  nome   text primary key,
  valore text not null
);
alter table segreti_interni enable row level security;
insert into segreti_interni (nome, valore) values ('cron', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''));

select cron.schedule(
  'controlla-ebay',
  '*/10 * * * *',
  $$
  select net.http_post(
    url     := 'https://rcappsvdyqqedyunybmp.supabase.co/functions/v1/controlla-ebay',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select valore from public.segreti_interni where nome = 'cron')
    ),
    body    := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);

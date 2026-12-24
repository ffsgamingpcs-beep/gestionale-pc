-- Super notifica su ntfy (app Android scelta da Francesco per la suoneria): si pubblica dal database con pg_net,
-- perché ntfy.sh risponde 429 alle richieste dagli IP condivisi delle Edge Functions. Il canale sta in segreti_interni.
create or replace function public.invia_ntfy(titolo text, messaggio text, link text default null)
returns bigint language sql security definer set search_path = public, extensions as $$
  select net.http_post(
    url := 'https://ntfy.sh/',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := jsonb_strip_nulls(jsonb_build_object(
      'topic', (select valore from segreti_interni where nome = 'ntfy_topic'),
      'priority', 5, 'tags', jsonb_build_array('fire'),
      'title', titolo, 'message', messaggio, 'click', nullif(link, ''))),
    timeout_milliseconds := 15000)
  where exists (select 1 from segreti_interni where nome = 'ntfy_topic');
$$;
revoke all on function public.invia_ntfy(text, text, text) from public, anon, authenticated;
grant execute on function public.invia_ntfy(text, text, text) to service_role;

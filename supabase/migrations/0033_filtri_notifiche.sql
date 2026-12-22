-- Notifiche push modificabili da Francesco: store, tipi, sconto minimo, componenti.
alter table public.impostazioni
  add column if not exists push_fonti text[] not null default '{ebay,subito,facebook,vinted}',
  add column if not exists push_tipi text[] not null default '{offerta,bundle}',
  add column if not exists push_sconto_min numeric not null default 0 check (push_sconto_min between 0 and 90);
alter table public.ricerche add column if not exists push_attivo boolean not null default true;
comment on column public.impostazioni.push_tipi is 'Notifiche push: offerta (compralo subito), asta, bundle, avviso (avvisi Subito senza prezzo)';
comment on column public.impostazioni.push_sconto_min is 'Notifiche push: sconto minimo % rispetto al riferimento (0 = tutte; senza sconto noto passano solo con 0)';
comment on column public.ricerche.push_attivo is 'Notifiche push per questo componente';

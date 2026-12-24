-- Super notifica (Francesco 24/12): offerte almeno push_super_sconto_min % sotto il riferimento, una notifica per annuncio
-- che resta sullo schermo (sw.js), inviata subito dopo il giro eBay.
alter table public.impostazioni
  add column if not exists push_super_attiva boolean not null default true,
  add column if not exists push_super_sconto_min numeric not null default 50 check (push_super_sconto_min between 10 and 95);
comment on column public.impostazioni.push_super_sconto_min is 'Super notifica: sconto minimo % sotto il riferimento (default 50)';

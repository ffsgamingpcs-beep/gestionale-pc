-- Notifiche push per le aste salvate (stato 'interessante') in scadenza, chieste da Francesco il 22/12.
-- Interruttore separato da push_tipi 'asta' (le altre aste restano come le ha scelte lui) e anticipi modificabili.
alter table public.impostazioni
  add column if not exists push_aste_salvate boolean not null default true,
  add column if not exists push_aste_anticipi int[] not null default '{60,15}'
    check (cardinality(push_aste_anticipi) between 1 and 5 and 1 <= all(push_aste_anticipi) and 1440 >= all(push_aste_anticipi));
comment on column public.impostazioni.push_aste_salvate is 'Notifiche push per le aste segnate interessante che stanno per scadere';
comment on column public.impostazioni.push_aste_anticipi is 'Minuti prima della scadenza in cui avvisare (es. {60,15}); il controllo gira ogni 5 minuti';
-- anticipi già avvisati per questa asta: niente ripetizioni
alter table public.annunci add column if not exists avvisi_asta int[] not null default '{}';

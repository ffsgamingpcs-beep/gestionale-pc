-- Notifiche push (Web Push) sul telefono: iscrizioni dei dispositivi, interruttore generale.
-- Le chiavi VAPID stanno in segreti_interni (vapid_privata, vapid_pubblica), inserite a mano, mai nel repo.
create table if not exists public.push_iscrizioni (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  dispositivo text,
  creata_il timestamptz not null default now(),
  ultimo_invio timestamptz,
  ultimo_errore text
);
alter table public.push_iscrizioni enable row level security;
create policy push_proprie_select on public.push_iscrizioni for select to authenticated using (user_id = auth.uid() and public.autorizzato());
create policy push_proprie_insert on public.push_iscrizioni for insert to authenticated with check (user_id = auth.uid() and public.autorizzato());
create policy push_proprie_update on public.push_iscrizioni for update to authenticated using (user_id = auth.uid() and public.autorizzato()) with check (user_id = auth.uid());
create policy push_proprie_delete on public.push_iscrizioni for delete to authenticated using (user_id = auth.uid() and public.autorizzato());
grant select, insert, update, delete on public.push_iscrizioni to authenticated;
grant all on public.push_iscrizioni to service_role;

alter table public.impostazioni add column if not exists push_attive boolean not null default true;

-- gli annunci già presenti non devono partire tutti insieme alla prima notifica
update public.annunci set notificato = true where notificato = false;

-- Il gestionale va online: non basta essere "autenticati", serve essere nella lista degli autorizzati.
-- Così anche se qualcuno si registrasse, non vedrebbe né modificherebbe niente.
create table utenti_autorizzati (user_id uuid primary key references auth.users(id) on delete cascade);
alter table utenti_autorizzati enable row level security;
-- Al momento della migrazione l'unico utente è Francesco
insert into utenti_autorizzati (user_id) select id from auth.users;

create or replace function public.autorizzato() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.utenti_autorizzati where user_id = (select auth.uid()))
$$;
revoke execute on function public.autorizzato() from public, anon;
grant execute on function public.autorizzato() to authenticated;

do $$
declare t text;
begin
  foreach t in array array['annunci','build_salvate','componenti','impostazioni','modelli','pc','ricerche'] loop
    execute format('drop policy if exists "utente autenticato" on %I', t);
    execute format('create policy "solo autorizzati" on %I for all to authenticated using ((select public.autorizzato())) with check ((select public.autorizzato()))', t);
  end loop;
  foreach t in array array['email_avvisi','notifiche_telefono'] loop
    execute format('drop policy if exists "utente autenticato" on %I', t);
    execute format('create policy "solo autorizzati" on %I for select to authenticated using ((select public.autorizzato()))', t);
  end loop;
end $$;

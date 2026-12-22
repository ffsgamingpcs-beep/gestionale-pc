-- Le Edge Functions (service_role) controllano se l'utente loggato è in utenti_autorizzati:
-- senza questo GRANT la lettura falliva e invia-notifiche/analisi-prezzi rispondevano 403 a Francesco.
grant select on public.utenti_autorizzati to service_role;

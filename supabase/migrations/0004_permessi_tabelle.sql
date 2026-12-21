-- I nuovi progetti Supabase non danno permessi automatici alle tabelle: li diamo esplicitamente.
grant select, insert, update, delete on ricerche, impostazioni, annunci, pc, componenti to authenticated;
grant select, insert, update, delete on ricerche, impostazioni, annunci, pc, componenti, segreti_interni to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

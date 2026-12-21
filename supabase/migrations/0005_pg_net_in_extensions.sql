-- Sposta pg_net fuori dallo schema public (avviso di sicurezza Supabase)
drop extension if exists pg_net;
create extension pg_net schema extensions;

-- Offerte: Francesco segna che ha contattato il venditore (data e ora; null = non contattato)
alter table annunci add column if not exists contattato_il timestamptz;

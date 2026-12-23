-- Età massima degli annunci (Francesco 23/12: 60 giorni). pubblicato_il = data di pubblicazione sul sito (null = non nota, non conta come vecchio)
alter table annunci add column if not exists pubblicato_il timestamptz;
alter table impostazioni add column if not exists annunci_eta_max_giorni int not null default 60 check (annunci_eta_max_giorni between 1 and 3650);

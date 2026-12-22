-- Bundle (più componenti nello stesso annuncio): sezione a parte in Offerte, fuori dalle medie
alter table annunci
  add column if not exists bundle boolean not null default false,
  add column if not exists bundle_pezzi jsonb,          -- [{"ricerca_id":5,"nome":"Ryzen 7 5700X3D","rif":225}]
  add column if not exists bundle_rif_somma numeric,    -- somma dei riferimenti dei pezzi riconosciuti
  add column if not exists bundle_affidabile boolean not null default false; -- risparmio mostrato solo se true

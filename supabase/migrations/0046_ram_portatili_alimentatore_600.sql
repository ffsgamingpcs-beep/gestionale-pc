-- Richiesta di Francesco (24/12/2026)
-- 1) RAM per portatili (SODIMM) tolte da ogni parte, in modo reversibile: ricerche.archiviata = true
--    le nasconde nel gestionale e spegne eBay, notifiche e ricerca di mercato. Gli annunci restano nel database.
alter table ricerche add column if not exists archiviata boolean not null default false;
update ricerche set archiviata = true, ebay_attivo = false, push_attivo = false, mercato_attivo = false
  where categoria = 'ram' and (nome ~* 'sodimm|laptop|portatil' or query ~* 'sodimm|so-dimm');

-- 2) Nuovo componente: alimentatore da 600 W (catalogo del builder + ricerca). Riferimento di partenza = stima,
--    da sostituire con i dati reali (analisi eBay lanciata subito dopo).
insert into modelli (categoria, nome, valore_usato, potenza_w, attivo)
select 'alimentatore', 'Alimentatore 600W', 40, 600, true
where not exists (select 1 from modelli where categoria = 'alimentatore' and potenza_w = 600);
insert into ricerche (nome, query, escludi, prezzo_rif, categoria, modello_id, scarta_sotto_pct)
select 'Alimentatore 600W', 'alimentatore 600w', array['notebook', 'laptop', 'portatile', 'adattatore', 'caricabatterie'], 40,
  'alimentatore', (select id from modelli where categoria = 'alimentatore' and potenza_w = 600 limit 1), 55
where not exists (select 1 from ricerche where nome = 'Alimentatore 600W');

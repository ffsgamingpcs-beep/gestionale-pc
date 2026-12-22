-- Token di verifica per l'endpoint eBay Marketplace Account Deletion (funzione ebay-cancellazione)
insert into segreti_interni (nome, valore) values ('ebay_verifica', 'gestionalepc_' || replace(gen_random_uuid()::text, '-', '')) on conflict (nome) do nothing;

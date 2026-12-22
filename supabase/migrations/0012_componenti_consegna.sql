-- Stato della consegna di ogni pezzo comprato: spedito (in arrivo) o arrivato
alter table componenti add column consegna text not null default 'arrivato' check (consegna in ('spedito','arrivato'));

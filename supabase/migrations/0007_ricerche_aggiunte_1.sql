-- Ricerche aggiunte su richiesta di Francesco (prezzi = stime da verificare)
insert into ricerche (nome,categoria,query,escludi,prezzo_max,prezzo_rif) values
  ('SSD M.2 2TB','ssd','ssd (nvme, m.2) 2tb',array['esterno','case','adattatore','enclosure','box']::text[],90,115),
  ('SSD M.2 4TB','ssd','ssd (nvme, m.2) 4tb',array['esterno','case','adattatore','enclosure','box']::text[],180,230),
  ('RTX 5060 Ti 16GB','gpu','rtx 5060 ti 16gb',array['8gb','laptop','notebook']::text[],340,400),
  ('RX 9060 XT','gpu','rx 9060 xt',array['laptop','notebook']::text[],260,310),
  ('RX 9060','gpu','rx 9060',array['xt','laptop','notebook']::text[],210,250),
  ('RX 9070','gpu','rx 9070',array['xt','gre','laptop','notebook']::text[],450,530),
  ('DDR5 16GB','ram','ddr5 16gb',array['sodimm','so-dimm','notebook','laptop']::text[],55,70),
  ('DDR5 32GB laptop (SODIMM)','ram','ddr5 32gb (sodimm, so-dimm)',array[]::text[],100,125),
  ('DDR5 16GB laptop (SODIMM)','ram','ddr5 16gb (sodimm, so-dimm)',array[]::text[],45,60),
  ('DDR4 32GB laptop (SODIMM)','ram','ddr4 32gb (sodimm, so-dimm)',array[]::text[],50,65),
  ('DDR4 16GB laptop (SODIMM)','ram','ddr4 16gb (sodimm, so-dimm)',array[]::text[],25,35);

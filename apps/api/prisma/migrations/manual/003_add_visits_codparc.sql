-- Vínculo opcional da visita com o cliente do ERP.
--
-- Opcional de propósito: exigir cadastro antes de agendar inverteria o fluxo,
-- já que visita a prospect é justamente a tentativa de conquistar o cliente.
-- Fica nulo enquanto for prospect e é preenchido quando ele vira cliente.
--
-- Sem FK: o CODPARC vive no Oracle do Sankhya, não neste banco.
--
-- Rollback:
--   DROP INDEX IF EXISTS visits_codparc_index;
--   ALTER TABLE visits DROP COLUMN IF EXISTS codparc;

ALTER TABLE visits ADD COLUMN IF NOT EXISTS codparc INTEGER;

CREATE INDEX IF NOT EXISTS visits_codparc_index ON visits (codparc);

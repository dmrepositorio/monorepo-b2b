-- Registro das metas alteradas pelo painel (Metas), gravadas no Sankhya
-- (TGMMET ou TGFMET) pela API Gateway (DatasetSP.save). O ERP continua dono do
-- dado: esta tabela só diz quem mudou, quando, e de quanto para quanto.

CREATE TABLE IF NOT EXISTS meta_log (
    id          BIGSERIAL PRIMARY KEY,
    codvend     INTEGER       NOT NULL,
    mes         CHAR(7)       NOT NULL,
    user_id     BIGINT,
    usuario     VARCHAR(255)  NOT NULL,
    antes       NUMERIC(15,2) NOT NULL,
    depois      NUMERIC(15,2) NOT NULL,
    criado_em   TIMESTAMP(0)  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS meta_log_codvend_mes_idx
    ON meta_log (codvend, mes, criado_em DESC);

-- Rollback:
-- DROP TABLE IF EXISTS meta_log;

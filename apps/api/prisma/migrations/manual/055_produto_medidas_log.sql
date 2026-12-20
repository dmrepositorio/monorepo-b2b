-- Registro das alterações de peso e medidas feitas pelo painel
-- (Frete » Produtos sem peso), gravadas no cadastro do produto do Sankhya
-- (TGFPRO) pela API Gateway (DatasetSP.save). O ERP continua dono do dado:
-- esta tabela só diz quem mudou, quando, e de quanto para quanto.

CREATE TABLE IF NOT EXISTS produto_medidas_log (
    id          BIGSERIAL PRIMARY KEY,
    codprod     INTEGER      NOT NULL,
    user_id     BIGINT,
    usuario     VARCHAR(255) NOT NULL,
    antes       JSONB        NOT NULL,
    depois      JSONB        NOT NULL,
    criado_em   TIMESTAMP(0) NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS produto_medidas_log_codprod_idx
    ON produto_medidas_log (codprod, criado_em DESC);

-- Rollback:
-- DROP TABLE IF EXISTS produto_medidas_log;

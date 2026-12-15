-- Espelho dos vendedores do ERP lidos pela API Gateway do Sankhya (REST).
--
-- `origem` identifica o Gateway (ambiente + Client ID): o mesmo CODVEND em
-- outra empresa é outro vendedor, e trocar de credencial recomeça o espelho.
-- `erro_leitura` marca o vendedor que o Gateway não consegue devolver (ex.:
-- TIPVEND fora dos 7 tipos da API); os dados vêm então de /v1/usuarios.
-- `removido_no_erp` marca quem sumiu do ERP, sem apagar a linha.
-- Campos AD_* não entram.

CREATE TABLE IF NOT EXISTS erp_vendedores (
    codvend          INTEGER      NOT NULL PRIMARY KEY,
    origem           VARCHAR(300) NOT NULL,
    nome             VARCHAR(120) NOT NULL,
    ativo            BOOLEAN      NOT NULL DEFAULT TRUE,
    tipo             SMALLINT,
    email            VARCHAR(200),
    codemp           INTEGER,
    nome_empresa     VARCHAR(200),
    codparc          INTEGER,
    nome_parceiro    VARCHAR(200),
    codger           INTEGER,
    nome_gerente     VARCHAR(120),
    codcencus        INTEGER,
    nome_cencus      VARCHAR(200),
    codreg           INTEGER,
    nome_regiao      VARCHAR(200),
    codusu           INTEGER,
    nome_usuario     VARCHAR(120),
    email_usuario    VARCHAR(200),
    erro_leitura     VARCHAR(300),
    removido_no_erp  BOOLEAN      NOT NULL DEFAULT FALSE,
    sincronizado_em  TIMESTAMP(0) NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS erp_vendedores_origem_idx ON erp_vendedores (origem);

-- Rollback:
-- DROP TABLE IF EXISTS erp_vendedores;

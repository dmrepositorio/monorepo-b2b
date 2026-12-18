-- Espelho do saldo de estoque (TGFEST) lido pela API Gateway do Sankhya
-- (loadRecords na entidade padrão Estoque), para a carga offline do app.
--
-- A carga do app pede o saldo inteiro do grupo de empresas; pelo loadRecords
-- (50 linhas por chamada) isso não cabe numa requisição. A rotina relê o
-- saldo inteiro a cada GATEWAY_ESTOQUE_SYNC_MIN minutos (padrão 60) e apaga o
-- que não veio. Só linhas com saldo ou reserva diferentes de zero. Já somado
-- por produto, empresa e local (a PK da TGFEST também tem CONTROLE, CODPARC
-- e TIPO).
--
-- A tela (busca, detalhe) continua lendo o saldo ao vivo no ERP.

CREATE TABLE IF NOT EXISTS erp_estoque (
    codprod         INTEGER       NOT NULL,
    codemp          INTEGER       NOT NULL,
    codlocal        INTEGER       NOT NULL,
    estoque         NUMERIC(18,4) NOT NULL DEFAULT 0,
    reservado       NUMERIC(18,4) NOT NULL DEFAULT 0,
    origem          VARCHAR(300)  NOT NULL,
    sincronizado_em TIMESTAMP(0)  NOT NULL DEFAULT NOW(),
    PRIMARY KEY (codprod, codemp, codlocal)
);

CREATE INDEX IF NOT EXISTS erp_estoque_sincronizado_idx ON erp_estoque (sincronizado_em);

-- Rollback:
-- DROP TABLE IF EXISTS erp_estoque;

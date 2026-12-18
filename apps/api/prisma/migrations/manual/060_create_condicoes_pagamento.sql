-- Condições de pagamento do B2B, por negociação do ERP (TGFTPV.CODTIPVENDA).
--
-- As negociações vêm do ERP pela API Gateway (TipoNegociacao: código,
-- descrição, taxa de juro, ativo e versão vigente). Aqui fica só o que o ERP
-- padrão não tem e o B2B usa no pedido e no orçamento:
--   prazo            texto do prazo para o cliente ("30/60/90 dias");
--   desconto_maximo  desconto por item (%) aceito sem liberação, no lugar da
--                    taxa + tolerância do evento 25 da Social;
--   valor_maximo     teto do total quando o vendedor aumenta o preço, no lugar
--                    do AD_VLRMAXVENDA da Social.
-- Negociação sem linha aqui continua oferecida, com o desconto máximo igual à
-- taxa do ERP e sem teto.

CREATE TABLE IF NOT EXISTS condicoes_pagamento (
    codtipvenda      INTEGER       NOT NULL PRIMARY KEY,
    prazo            VARCHAR(60),
    desconto_maximo  NUMERIC(5,2)  CHECK (desconto_maximo IS NULL OR (desconto_maximo >= 0 AND desconto_maximo <= 100)),
    valor_maximo     NUMERIC(14,2) CHECK (valor_maximo IS NULL OR valor_maximo > 0),
    alterado_por     BIGINT,
    created_at       TIMESTAMP(0)  NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMP(0)  NOT NULL DEFAULT NOW()
);

-- Rollback:
-- DROP TABLE IF EXISTS condicoes_pagamento;

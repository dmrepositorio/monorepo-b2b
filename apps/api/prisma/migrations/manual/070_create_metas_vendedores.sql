-- Metas de venda dos vendedores, por mês, cadastradas no B2B.
--
-- A meta vinha da Social (FC_META_VENDA_MES_SOCIAL e campos AD_*), que o ERP
-- padrão não tem. O B2B guarda só o valor da meta; o realizado é lido do
-- Sankhya (CabecalhoNota pela API Gateway).

CREATE TABLE IF NOT EXISTS metas_vendedores (
    codvend       INTEGER        NOT NULL,
    mes           CHAR(7)        NOT NULL,
    valor         NUMERIC(14, 2) NOT NULL,
    alterado_por  BIGINT,
    updated_at    TIMESTAMP(0)   NOT NULL DEFAULT NOW(),
    PRIMARY KEY (codvend, mes),
    CONSTRAINT metas_vendedores_mes_ck CHECK (mes ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    CONSTRAINT metas_vendedores_valor_ck CHECK (valor >= 0)
);

-- Rollback:
-- DROP TABLE IF EXISTS metas_vendedores;

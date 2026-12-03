-- Modo teste do Mercado Pago (B2B-10 — Rodada 3).
--
-- Migration exclusivamente aditiva (somente CREATE ... IF NOT EXISTS):
--  1. Cria a SEQUENCE `mercadopago_teste_nunota_seq` para gerar NUNOTAs
--     sintéticos negativos (-1, -2, ...) para pedidos de teste, sem nunca
--     colidir com NUNOTAs positivos do ERP Sankhya e sem alterar tabelas
--     existentes (a migration 031 não é editada).
--  2. Cria a tabela auxiliar `mercadopago_test_orders` para persistir
--     localmente os dados do pedido de teste (valor calculado por leitura
--     do ERP/catálogo e itens) sem gravar nada no ERP.

CREATE SEQUENCE IF NOT EXISTS mercadopago_teste_nunota_seq
    INCREMENT BY 1
    MINVALUE 1
    START WITH 1
    CACHE 1;

CREATE TABLE IF NOT EXISTS mercadopago_test_orders (
    nunota      INTEGER       PRIMARY KEY,
    codparc     INTEGER       NOT NULL,
    codemp      INTEGER       NOT NULL,
    codvend     INTEGER       NOT NULL,
    valor       NUMERIC(14,2) NOT NULL,
    observacao  TEXT,
    itens       JSONB         NOT NULL DEFAULT '[]'::jsonb,
    created_at  TIMESTAMP(0)  NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMP(0)  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS mercadopago_test_orders_codparc_created_at_index
    ON mercadopago_test_orders (codparc, created_at DESC);

-- Plano de rollback (executar SOMENTE com consentimento expresso do responsável):
-- DROP TABLE IF EXISTS mercadopago_test_orders;
-- DROP SEQUENCE IF EXISTS mercadopago_teste_nunota_seq;

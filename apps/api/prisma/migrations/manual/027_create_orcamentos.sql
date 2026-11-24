-- Orçamentos de vendas gerados pelo vendedor no app e na web.
-- Salvos no Postgres porque o ERP não tem campo para orçamento fora do pedido.
-- Guarda o snapshot completo (cliente, vendedor, entrega, pagamento, totais e
-- itens) para consulta e reemissão do PDF a qualquer momento.

CREATE TABLE IF NOT EXISTS orcamentos (
    id                   BIGSERIAL      PRIMARY KEY,
    user_id              BIGINT         NOT NULL,
    codvend              INTEGER        NOT NULL,
    vendedor_nome        VARCHAR(160),
    vendedor_email       VARCHAR(180),
    codemp               INTEGER        NOT NULL,
    codparc              INTEGER        NOT NULL,
    cliente_razao_social VARCHAR(200),
    cliente_nome         VARCHAR(200),
    cliente_cnpj         VARCHAR(30),
    cliente_ie           VARCHAR(40),
    cliente_email        VARCHAR(180),
    cliente_perfil       VARCHAR(120),
    cliente_endereco     VARCHAR(350),
    codtipvenda          INTEGER,
    prazo_venda          VARCHAR(160),
    codcontato_entrega   INTEGER,
    cidade_entrega       VARCHAR(160),
    codparctransp        INTEGER,
    transportadora       VARCHAR(160),
    tipo_frete           VARCHAR(80),
    observacao           TEXT,
    total_itens          INTEGER        NOT NULL DEFAULT 0,
    total_pecas          NUMERIC(14, 4) NOT NULL DEFAULT 0,
    valor_produtos       NUMERIC(14, 2) NOT NULL DEFAULT 0,
    valor_desconto       NUMERIC(14, 2) NOT NULL DEFAULT 0,
    valor_com_desconto   NUMERIC(14, 2) NOT NULL DEFAULT 0,
    valor_frete          NUMERIC(14, 2) NOT NULL DEFAULT 0,
    despesas_acessorias  NUMERIC(14, 2) NOT NULL DEFAULT 0,
    valor_icms_st        NUMERIC(14, 2) NOT NULL DEFAULT 0,
    valor_total          NUMERIC(14, 2) NOT NULL DEFAULT 0,
    itens                JSONB          NOT NULL DEFAULT '[]'::jsonb,
    created_at           TIMESTAMP(0)   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS orcamentos_codvend_created_at_index
    ON orcamentos (codvend, created_at DESC);

CREATE INDEX IF NOT EXISTS orcamentos_codparc_created_at_index
    ON orcamentos (codparc, created_at DESC);

-- Rollback:
-- DROP TABLE IF EXISTS orcamentos;

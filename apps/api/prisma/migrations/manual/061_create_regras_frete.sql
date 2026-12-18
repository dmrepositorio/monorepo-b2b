-- Regras de frete do B2B: substituem a view FRETE_SOCIAL e as funções
-- fc_*_social da Social, que não existem no ERP padrão.
--
-- Cada regra diz que a transportadora (Parceiro com TRANSPORTADORA = 'S' no
-- ERP) atende a UF e/ou a cidade, numa faixa do total do pedido, com o tipo
-- de frete (C = CIF, a empresa paga; F = FOB, o cliente paga; S = sem frete;
-- R = retira) e o valor do frete. UF e cidade nulas valem para todas.
-- Para a mesma transportadora vale a regra mais específica (cidade, depois
-- UF, depois geral) e, empatando, a de menor prioridade.
-- O "CIF a partir de" mostrado ao cliente é o valor_min da próxima regra CIF
-- da mesma transportadora acima do total.

CREATE TABLE IF NOT EXISTS regras_frete (
    id              BIGSERIAL     PRIMARY KEY,
    codparctransp   INTEGER       NOT NULL,
    coduf           INTEGER,
    codcid          INTEGER,
    valor_min       NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (valor_min >= 0),
    valor_max       NUMERIC(14,2),
    cif_fob         CHAR(1)       NOT NULL CHECK (cif_fob IN ('C', 'F', 'S', 'R')),
    vlrfrete        NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (vlrfrete >= 0),
    tipo            VARCHAR(20),
    descricao       VARCHAR(120),
    prioridade      INTEGER       NOT NULL DEFAULT 0,
    padrao          BOOLEAN       NOT NULL DEFAULT FALSE,
    ativo           BOOLEAN       NOT NULL DEFAULT TRUE,
    alterado_por    BIGINT,
    created_at      TIMESTAMP(0)  NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMP(0)  NOT NULL DEFAULT NOW(),
    CHECK (valor_max IS NULL OR valor_max >= valor_min)
);

CREATE INDEX IF NOT EXISTS regras_frete_local_idx ON regras_frete (coduf, codcid) WHERE ativo;

-- Rollback:
-- DROP TABLE IF EXISTS regras_frete;

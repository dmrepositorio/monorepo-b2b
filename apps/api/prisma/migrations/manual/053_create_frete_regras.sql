-- Frete próprio do B2B: reserva para quando as tabelas de cálculo de frete do
-- Sankhya não têm rota para o cliente (ou, se o painel mandar, junto com elas).
--
-- Modelo de "tabela de frete" usado no mercado (VTEX, WooCommerce, Magento,
-- Nuvemshop) e na composição das transportadoras de carga fracionada
-- (SETCESP/NTC): destino, faixa de valor e de peso, e o preço como
--   valor_fixo + percentual% da nota + valor_kg × peso + pedágio por 100 kg,
-- nunca abaixo do mínimo, e grátis (CIF) a partir de um total.
--
-- Destino: cidade (CODCID) > faixa de CEP > UF (CODUF) > qualquer. Para a mesma
-- transportadora vale a regra mais específica que atende e, empatando, a de
-- menor prioridade. Transportadora: Parceiro com TRANSPORTADORA = 'S' no ERP.

CREATE TABLE IF NOT EXISTS frete_regras (
    id              BIGSERIAL     PRIMARY KEY,
    codparctransp   INTEGER       NOT NULL,
    descricao       VARCHAR(120),
    modalidade      VARCHAR(30),
    coduf           INTEGER,
    codcid          INTEGER,
    cep_ini         CHAR(8),
    cep_fim         CHAR(8),
    valor_min       NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (valor_min >= 0),
    valor_max       NUMERIC(14,2),
    peso_min        NUMERIC(14,3) NOT NULL DEFAULT 0 CHECK (peso_min >= 0),
    peso_max        NUMERIC(14,3),
    valor_fixo      NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (valor_fixo >= 0),
    percentual      NUMERIC(7,4)  NOT NULL DEFAULT 0 CHECK (percentual >= 0 AND percentual <= 100),
    valor_kg        NUMERIC(14,4) NOT NULL DEFAULT 0 CHECK (valor_kg >= 0),
    pedagio_100kg   NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (pedagio_100kg >= 0),
    minimo          NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (minimo >= 0),
    gratis_acima    NUMERIC(14,2) CHECK (gratis_acima IS NULL OR gratis_acima >= 0),
    prazo_dias      INTEGER       CHECK (prazo_dias IS NULL OR prazo_dias >= 0),
    prioridade      INTEGER       NOT NULL DEFAULT 0,
    padrao          BOOLEAN       NOT NULL DEFAULT FALSE,
    ativo           BOOLEAN       NOT NULL DEFAULT TRUE,
    alterado_por    BIGINT,
    created_at      TIMESTAMP(0)  NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMP(0)  NOT NULL DEFAULT NOW(),
    CHECK (valor_max IS NULL OR valor_max >= valor_min),
    CHECK (peso_max IS NULL OR peso_max >= peso_min),
    CHECK ((cep_ini IS NULL) = (cep_fim IS NULL)),
    CHECK (cep_ini IS NULL OR (cep_ini ~ '^[0-9]{8}$' AND cep_fim ~ '^[0-9]{8}$' AND cep_fim >= cep_ini))
);

CREATE INDEX IF NOT EXISTS frete_regras_ativas_idx ON frete_regras (codparctransp) WHERE ativo;

-- Rollback:
-- DROP TABLE IF EXISTS frete_regras;

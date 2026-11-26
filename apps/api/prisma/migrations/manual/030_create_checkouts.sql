-- Check-out de visita do vendedor: registra a saída do cliente com data/hora,
-- dados do cliente e campo de texto livre (até 1.000 caracteres).
--
-- Salvo apenas no Postgres local (sem gravação no ERP Sankhya).

CREATE TABLE IF NOT EXISTS checkouts (
    id             BIGSERIAL     PRIMARY KEY,
    codparc        INTEGER       NOT NULL,
    nomeparc       VARCHAR(200),
    cliente_cnpj   VARCHAR(30),
    cliente_cidade VARCHAR(160),
    codvend        INTEGER       NOT NULL,
    nomevend       VARCHAR(160),
    registrado_em  TIMESTAMP(0)  NOT NULL DEFAULT NOW(),
    observacao     VARCHAR(1000) NOT NULL DEFAULT '',
    created_at     TIMESTAMP(0)  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS checkouts_registrado_em_index
    ON checkouts (registrado_em DESC, id DESC);

CREATE INDEX IF NOT EXISTS checkouts_codvend_registrado_em_index
    ON checkouts (codvend, registrado_em DESC);

CREATE INDEX IF NOT EXISTS checkouts_codparc_registrado_em_index
    ON checkouts (codparc, registrado_em DESC);

-- Rollback:
-- DROP TABLE IF EXISTS checkouts;

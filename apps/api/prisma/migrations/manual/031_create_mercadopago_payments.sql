-- Pagamentos online via Mercado Pago (cartão tokenizado, Pix e boleto) para
-- empresas com CNPJ (B2B-10).
--
-- Migration exclusivamente aditiva: cria apenas novas tabelas e índices para
-- travar a confirmação manual de pedidos online, persistir tentativas de
-- pagamento (com idempotência) e controlar a idempotência dos webhooks.

CREATE TABLE IF NOT EXISTS mercadopago_orders (
    nunota                  INTEGER      PRIMARY KEY,
    codparc                 INTEGER      NOT NULL,
    metodo                  VARCHAR(20)  NOT NULL,
    codtipvenda             INTEGER      NOT NULL,
    status                  VARCHAR(30)  NOT NULL DEFAULT 'aguardando_pagamento',
    mp_payment_id_aprovado  VARCHAR(64),
    confirmado_erp_em       TIMESTAMP(0),
    ultimo_erro_erp         VARCHAR(500),
    created_at              TIMESTAMP(0) NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMP(0) NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS mercadopago_orders_codparc_created_at_index
    ON mercadopago_orders (codparc, created_at DESC);

CREATE INDEX IF NOT EXISTS mercadopago_orders_status_index
    ON mercadopago_orders (status);

CREATE TABLE IF NOT EXISTS mercadopago_payments (
    id                      BIGSERIAL     PRIMARY KEY,
    nunota                  INTEGER       NOT NULL,
    codparc                 INTEGER       NOT NULL,
    user_id                 BIGINT        NOT NULL,
    metodo                  VARCHAR(20)   NOT NULL,
    idempotency_key         VARCHAR(64)   NOT NULL,
    mp_payment_id           VARCHAR(64),
    status                  VARCHAR(40)   NOT NULL DEFAULT 'creating',
    status_detail           VARCHAR(100),
    valor                   NUMERIC(14,2) NOT NULL,
    parcelas                SMALLINT      NOT NULL DEFAULT 1,
    payment_method_id       VARCHAR(50),
    issuer_id               VARCHAR(50),
    pix_qr_code             TEXT,
    pix_qr_code_base64      TEXT,
    boleto_url              VARCHAR(1000),
    boleto_linha_digitavel  VARCHAR(120),
    expira_em               TIMESTAMPTZ(0),
    aprovado_em             TIMESTAMPTZ(0),
    ultimo_payload_seguro   JSONB,
    created_at              TIMESTAMP(0)  NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMP(0)  NOT NULL DEFAULT NOW(),

    CONSTRAINT mercadopago_payments_idempotency_key_unique UNIQUE (idempotency_key),
    CONSTRAINT mercadopago_payments_mp_payment_id_unique UNIQUE (mp_payment_id)
);

CREATE INDEX IF NOT EXISTS mercadopago_payments_nunota_created_at_index
    ON mercadopago_payments (nunota, created_at DESC);

CREATE INDEX IF NOT EXISTS mercadopago_payments_codparc_created_at_index
    ON mercadopago_payments (codparc, created_at DESC);

CREATE INDEX IF NOT EXISTS mercadopago_payments_status_index
    ON mercadopago_payments (status);

CREATE TABLE IF NOT EXISTS mercadopago_webhook_events (
    id                 BIGSERIAL    PRIMARY KEY,
    event_key          VARCHAR(160) NOT NULL,
    x_request_id       VARCHAR(120),
    mp_notification_id VARCHAR(80),
    mp_payment_id      VARCHAR(64),
    action             VARCHAR(80),
    event_type         VARCHAR(40),
    status_consultado  VARCHAR(40),
    nunota             INTEGER,
    processado         BOOLEAN      NOT NULL DEFAULT FALSE,
    resultado          VARCHAR(80),
    erro               VARCHAR(500),
    received_at        TIMESTAMP(0) NOT NULL DEFAULT NOW(),
    processed_at       TIMESTAMP(0),

    CONSTRAINT mercadopago_webhook_events_event_key_unique UNIQUE (event_key)
);

CREATE INDEX IF NOT EXISTS mercadopago_webhook_events_mp_payment_id_index
    ON mercadopago_webhook_events (mp_payment_id, received_at DESC);

CREATE INDEX IF NOT EXISTS mercadopago_webhook_events_nunota_index
    ON mercadopago_webhook_events (nunota, received_at DESC);

-- Rollback:
-- DROP TABLE IF EXISTS mercadopago_webhook_events;
-- DROP TABLE IF EXISTS mercadopago_payments;
-- DROP TABLE IF EXISTS mercadopago_orders;

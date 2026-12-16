-- Check-in de visita gravado no próprio B2B (antes ia para a AD_CHECKINB2B
-- do ERP, que só existe na Social e não é campo padrão do Sankhya).
--
-- Guarda junto o nome do cliente e do vendedor no momento da visita, como o
-- `checkouts`: a tela de check-ins não precisa ir ao ERP para mostrar a lista.
-- `distancia_metros` é a distância entre o GPS do vendedor e o endereço do
-- cliente; nula quando a coordenada do cliente não foi achada.
--
-- O `codchk` continua sendo a chave das fotos (`checkin_foto`). A numeração
-- começa depois do maior `codchk` que já tem foto, para visita nova nunca
-- herdar a foto de uma visita gravada no ERP.

CREATE TABLE IF NOT EXISTS checkins (
    codchk            INTEGER       NOT NULL PRIMARY KEY,
    codparc           INTEGER       NOT NULL,
    nomeparc          VARCHAR(200),
    cliente_cnpj      VARCHAR(30),
    codvend           INTEGER       NOT NULL,
    nomevend          VARCHAR(160),
    registrado_em     TIMESTAMPTZ(0) NOT NULL,
    latitude          NUMERIC(10,7) NOT NULL,
    longitude         NUMERIC(10,7) NOT NULL,
    latitude_cliente  NUMERIC(10,7),
    longitude_cliente NUMERIC(10,7),
    distancia_metros  INTEGER,
    justificativa     VARCHAR(500),
    created_at        TIMESTAMPTZ(0) NOT NULL DEFAULT NOW()
);

CREATE SEQUENCE IF NOT EXISTS checkins_codchk_seq OWNED BY checkins.codchk;

SELECT setval('checkins_codchk_seq', GREATEST(m, 1), m > 0)
  FROM (SELECT GREATEST(
                 (SELECT COALESCE(MAX(codchk), 0) FROM checkin_foto),
                 (SELECT COALESCE(MAX(codchk), 0) FROM checkins)
               ) AS m) x;

ALTER TABLE checkins ALTER COLUMN codchk SET DEFAULT nextval('checkins_codchk_seq');

CREATE INDEX IF NOT EXISTS checkins_codvend_registrado_em_index
    ON checkins (codvend, registrado_em DESC);
CREATE INDEX IF NOT EXISTS checkins_codparc_registrado_em_index
    ON checkins (codparc, registrado_em DESC);
CREATE INDEX IF NOT EXISTS checkins_registrado_em_index
    ON checkins (registrado_em DESC, codchk DESC);

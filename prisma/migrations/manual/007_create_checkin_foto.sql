-- Foto da fachada tirada no check-in de visita.
--
-- O check-in em si mora no Oracle do Sankhya (AD_CHECKINVIDYA), que não tem
-- coluna para anexo e cujo dicionário teria que ser alterado à mão para ganhar
-- uma. Aqui fica só o anexo, ligado pelo CODCHK — 1 foto por visita.
--
-- Por que tanto campo de metadado: a foto é a prova de que o vendedor esteve
-- na porta do cliente. A regra é "tem que bater na hora, proibido galeria", e
-- o app já só abre a câmera. Mas o app roda no aparelho do vendedor, e o que
-- vem de lá é palavra dele. O que dá para conferir do lado do servidor:
--
--   sha256           -> mesma foto usada em duas visitas aparece na hora.
--   capturado_em     -> EXIF DateTimeOriginal, o relógio da câmera.
--   recebido_em      -> relógio do servidor, esse não dá para forjar.
--   atraso_segundos  -> distância entre os dois. Foto de galeria costuma vir
--                       com horas ou dias de atraso; foto batida na hora vem
--                       com segundos.
--   exif_latitude    -> GPS gravado dentro da foto pela câmera. Quando existe,
--                       é uma segunda testemunha independente do GPS que o app
--                       mandou — as duas têm que bater.
--   exif             -> o EXIF inteiro, cru. A pergunta que o gestor vai fazer
--                       daqui a seis meses não dá para adivinhar hoje.
--
-- capturado_em e exif_* são NULL quando o aparelho não grava EXIF (acontece).
-- Nesse caso sobra recebido_em, que já basta para o caso comum.

CREATE TABLE IF NOT EXISTS checkin_foto (
    codchk          INTEGER      NOT NULL PRIMARY KEY,
    codparc         INTEGER      NOT NULL,
    codvend         INTEGER      NOT NULL,
    object_key      VARCHAR(255) NOT NULL,
    mime            VARCHAR(60)  NOT NULL,
    bytes           INTEGER      NOT NULL,
    sha256          VARCHAR(64)  NOT NULL,
    capturado_em    TIMESTAMP(0),
    recebido_em     TIMESTAMP(0) NOT NULL DEFAULT NOW(),
    atraso_segundos INTEGER,
    camera_marca    VARCHAR(80),
    camera_modelo   VARCHAR(80),
    gps_latitude    NUMERIC(10, 7),
    gps_longitude   NUMERIC(10, 7),
    exif_latitude   NUMERIC(10, 7),
    exif_longitude  NUMERIC(10, 7),
    exif            JSON,
    created_at      TIMESTAMP(0) NOT NULL DEFAULT NOW()
);

-- "Todas as fotos deste cliente", para o gestor comparar fachadas entre
-- visitas.
CREATE INDEX IF NOT EXISTS checkin_foto_codparc_index ON checkin_foto (codparc);

-- "Esta foto já foi usada antes?" — a busca que pega reaproveitamento.
CREATE INDEX IF NOT EXISTS checkin_foto_sha256_index ON checkin_foto (sha256);

-- Rollback:
-- DROP TABLE IF EXISTS checkin_foto;

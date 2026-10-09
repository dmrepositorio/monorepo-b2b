-- Banners da vitrine, cadastrados pelo painel.
--
-- Por que existe uma tabela e não um arquivo de configuração:
--
--   • quem troca banner é o time comercial, não quem faz deploy. Campanha
--     entra e sai em dias, e esperar release para isso não funciona.
--   • o mesmo espaço recebe várias artes que se alternam (o carrossel da home
--     tem os pontinhos), então precisa de ordem e de liga/desliga por peça.
--
-- `slot` é ONDE o banner aparece. É string e não FK porque o conjunto de
-- espaços é do layout, não do banco — criar um espaço novo é mexer no front de
-- qualquer forma. Os valores válidos vivem no código (BANNER_SLOTS), que é o
-- mesmo motivo pelo qual o catálogo de permissões também mora lá.
--
-- `object_key` aponta para o MinIO. A imagem não vem para o Postgres: o bucket
-- já serve arquivo, e binário em banco só atrapalha backup.
--
-- `ordem` controla a sequência da rotação dentro do slot. `ativo` desliga uma
-- peça sem apagá-la — campanha que volta no ano seguinte é reaproveitada.
--
-- `link` é opcional: banner institucional não leva a lugar nenhum.

CREATE TABLE IF NOT EXISTS banners (
    id         BIGSERIAL    PRIMARY KEY,
    slot       VARCHAR(40)  NOT NULL,
    object_key VARCHAR(255) NOT NULL,
    mime       VARCHAR(60)  NOT NULL,
    bytes      INTEGER      NOT NULL,
    -- titulo: texto alternativo da imagem (acessibilidade e leitura do painel)
    titulo     VARCHAR(120),
    link       VARCHAR(500),
    ordem      SMALLINT     NOT NULL DEFAULT 0,
    ativo      BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP(0) NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP(0) NOT NULL DEFAULT NOW()
);

-- A vitrine pergunta sempre "os ativos deste slot, na ordem".
CREATE INDEX IF NOT EXISTS banners_slot_ordem_index ON banners (slot, ordem);

-- Rollback:
-- DROP TABLE IF EXISTS banners;

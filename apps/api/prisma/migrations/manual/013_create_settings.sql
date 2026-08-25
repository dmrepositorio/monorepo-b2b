-- Configurações da vitrine, editáveis pelo painel.
--
-- Chave/valor em vez de uma coluna por ajuste: o que a loja quer configurar
-- muda com o tempo (logo hoje, cor e telefone amanhã), e cada ajuste novo não
-- pode virar uma migration. As chaves válidas vivem no código (SETTINGS), pelo
-- mesmo motivo do catálogo de permissões e dos slots de banner — chave
-- inventada pelo painel não seria lida por ninguém.
--
-- As quatro colunas de arquivo existem porque parte das configurações É um
-- arquivo (o logo). `object_key` aponta para o MinIO; o binário não vem para o
-- Postgres. Para ajuste de texto elas ficam nulas e só `valor` é usado.

CREATE TABLE IF NOT EXISTS settings (
    chave      VARCHAR(60)  NOT NULL PRIMARY KEY,
    valor      TEXT,
    object_key VARCHAR(255),
    mime       VARCHAR(60),
    bytes      INTEGER,
    updated_at TIMESTAMP(0) NOT NULL DEFAULT NOW()
);

-- Rollback:
-- DROP TABLE IF EXISTS settings;

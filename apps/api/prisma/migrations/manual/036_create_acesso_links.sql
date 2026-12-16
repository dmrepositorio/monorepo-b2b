-- Links de uso único do acesso do vendedor: convite (criar a primeira senha)
-- e redefinição de senha. Guarda só o SHA-256 do token; o token em si vai
-- no e-mail e não fica no banco.
--
-- `usado_em` marca o link usado ou substituído por um novo: só o último link
-- de cada finalidade vale.

CREATE TABLE IF NOT EXISTS acesso_links (
    id          BIGSERIAL    PRIMARY KEY,
    user_id     BIGINT       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    finalidade  VARCHAR(20)  NOT NULL,
    token_hash  CHAR(64)     NOT NULL UNIQUE,
    expira_em   TIMESTAMP(0) NOT NULL,
    usado_em    TIMESTAMP(0),
    criado_por  BIGINT,
    created_at  TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS acesso_links_user_finalidade_index
    ON acesso_links (user_id, finalidade);

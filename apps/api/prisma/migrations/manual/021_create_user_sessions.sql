-- Sessão de login controlada pelo servidor.
--
-- Antes o JWT valia 30 dias sozinho: sair só apagava o token do aparelho, e
-- quem tivesse copiado o token continuava entrando. Agora cada login abre uma
-- linha aqui e o token leva o `id` dela; o guard confere a linha a cada
-- requisição.
--
-- A sessão cai com 1h sem requisição (`last_used_at`) ou 24h depois do login
-- (`created_at`), mesmo com uso contínuo. Os dois prazos vêm do .env
-- (SESSAO_INATIVIDADE_MIN, SESSAO_MAXIMA_HORAS). O logout preenche `ended_at`.

CREATE TABLE IF NOT EXISTS user_sessions (
    id            UUID         PRIMARY KEY,
    user_id       BIGINT       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at    TIMESTAMP(0) NOT NULL DEFAULT NOW(),
    last_used_at  TIMESTAMP(0) NOT NULL DEFAULT NOW(),
    ended_at      TIMESTAMP(0)
);

CREATE INDEX IF NOT EXISTS user_sessions_user_id_index ON user_sessions (user_id);

-- Rollback:
-- DROP TABLE IF EXISTS user_sessions;

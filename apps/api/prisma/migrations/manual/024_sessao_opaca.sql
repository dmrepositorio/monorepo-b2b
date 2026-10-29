-- Sessão com token opaco e dados do login guardados no servidor.
--
-- O token deixa de ser JWT (que levava perfil e CODVEND dentro, legíveis por
-- quem abrisse o cookie): passa a ser um valor aleatório, e aqui fica só o
-- SHA-256 dele — vazar a tabela não entrega sessão nenhuma. Sessões antigas
-- (sem hash) não casam com token nenhum e caem no próximo acesso.
--
-- `dados` é o que a loja guardava no cookie: o retorno do login e o cliente
-- que o vendedor está atendendo. Agora o browser só tem o token, e esse
-- cliente é validado contra a carteira antes de entrar aqui.
--
-- `audit_log.ip`: tentativa negada (403) é registrada com o IP de origem.

ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS token_hash CHAR(64);
ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS dados JSONB;
CREATE UNIQUE INDEX IF NOT EXISTS user_sessions_token_hash_unique
    ON user_sessions (token_hash);

ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS ip VARCHAR(64);

-- Rollback:
-- ALTER TABLE audit_log DROP COLUMN ip;
-- DROP INDEX IF EXISTS user_sessions_token_hash_unique;
-- ALTER TABLE user_sessions DROP COLUMN dados;
-- ALTER TABLE user_sessions DROP COLUMN token_hash;

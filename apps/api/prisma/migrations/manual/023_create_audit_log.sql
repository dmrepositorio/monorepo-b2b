-- Log de auditoria das operações do portal.
--
-- No ERP tudo entra pelo usuário técnico (B2B), então o Sankhya não diz quem
-- fez o quê — só o CODVEND do pedido aponta o vendedor. Esta tabela guarda o
-- usuário real de cada operação (POST/PUT/PATCH/DELETE com sessão): quem,
-- como qual vendedor/cliente, em qual rota, com qual resultado. Consultas
-- (GET) não entram: seriam milhares de linhas por dia de catálogo.

CREATE TABLE IF NOT EXISTS audit_log (
    id          BIGSERIAL    PRIMARY KEY,
    user_id     BIGINT       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    sid         UUID,
    perfil      VARCHAR(20)  NOT NULL,
    codvend     INTEGER,
    codparc     INTEGER,
    metodo      VARCHAR(10)  NOT NULL,
    rota        VARCHAR(255) NOT NULL,
    status      INTEGER      NOT NULL,
    nunota      INTEGER,
    created_at  TIMESTAMP(0) NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS audit_log_user_id_created_at_index
    ON audit_log (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_log_nunota_index
    ON audit_log (nunota) WHERE nunota IS NOT NULL;

-- Rollback:
-- DROP TABLE IF EXISTS audit_log;

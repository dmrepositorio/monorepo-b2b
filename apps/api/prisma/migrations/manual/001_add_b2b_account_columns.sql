-- Colunas do fluxo de conta B2B (company) na tabela local `users`.
--
-- Na API antiga esses campos viviam em AD_USUARIOEXTERNO (Sankhya). Como a
-- conta passa a ser gravada localmente, eles vêm para cá:
--
--   CODIGO_VERIFICACAO -> verification_code        (bcrypt do código de 6 dígitos)
--   EXP_VCODE          -> verification_expires_at
--   REDEFINIR_SENHA    -> reset_password
--   LIBERADO           -> released
--
-- VERIFICADO não vira coluna: já existe `email_verified_at` (not null = verificado).
--
-- Aditivo e idempotente. `users` é compartilhada com a API Laravel antiga —
-- colunas novas anuláveis não afetam o Eloquent, que preenche só o $fillable.

ALTER TABLE users ADD COLUMN IF NOT EXISTS verification_code       VARCHAR(255);
ALTER TABLE users ADD COLUMN IF NOT EXISTS verification_expires_at TIMESTAMP(0);
ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_password          BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS released                BOOLEAN NOT NULL DEFAULT TRUE;

-- Rollback:
-- ALTER TABLE users DROP COLUMN IF EXISTS verification_code;
-- ALTER TABLE users DROP COLUMN IF EXISTS verification_expires_at;
-- ALTER TABLE users DROP COLUMN IF EXISTS reset_password;
-- ALTER TABLE users DROP COLUMN IF EXISTS released;

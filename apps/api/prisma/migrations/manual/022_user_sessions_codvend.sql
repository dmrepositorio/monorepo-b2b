-- Vendedor resolvido no login, guardado na sessão do portal.
--
-- O pedido no ERP sai com o usuário técnico (B2B), não com o do vendedor —
-- então o CODVEND não pode vir do app: ele é fixado aqui no login (vínculo do
-- vendedor, ou o vendedor de atendimento do cliente PJ) e o `POST /orders`
-- usa este valor, ignorando o do corpo.

ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS codvend INTEGER;

-- Rollback:
-- ALTER TABLE user_sessions DROP COLUMN codvend;

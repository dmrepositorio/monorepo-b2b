-- Conserta as contas PJ criadas antes da correção no cadastro.
--
-- O `register()` gravava a conta com o `role` padrão do schema ('vendedor') e
-- não inseria nenhuma linha em `user_permissions`. Como o SessionGuard lê as
-- permissões do banco a cada request, essas contas entravam e não viam nada:
-- `/api/products`, `/api/orders` e o dashboard exigem permissão, então a home
-- logada aparecia vazia com "o catálogo não respondeu".
--
-- Duas correções, nesta ordem:
--   1. quem tem documento e senha local é conta de empresa, não vendedor;
--   2. o conjunto padrão do perfil `empresa` entra em user_permissions.
--
-- A lista de permissões é a mesma de PERMISSOES_DO_PERFIL.empresa em
-- `permissions.catalog.ts`. Ela vive no código, e este INSERT é só o backfill
-- de quem ficou para trás — contas novas já nascem com elas.

UPDATE users
   SET role = 'empresa', updated_at = NOW()
 WHERE documento IS NOT NULL
   AND password IS NOT NULL
   AND role = 'vendedor';

INSERT INTO user_permissions (user_id, permission)
SELECT u.id, p.permission
  FROM users u
 CROSS JOIN (VALUES
        ('catalogo.ver'),
        ('clientes.ver'),
        ('pedidos.ver'),
        ('pedidos.criar'),
        ('dashboard.ver')
      ) AS p(permission)
 WHERE u.role = 'empresa'
   AND u.password IS NOT NULL
ON CONFLICT DO NOTHING;

-- Rollback:
-- DELETE FROM user_permissions
--  WHERE user_id IN (SELECT id FROM users WHERE role = 'empresa');
-- UPDATE users SET role = 'vendedor' WHERE role = 'empresa';

-- Papel e permissões da conta, para o painel de admin.
--
-- O papel (`role`) diz o que a pessoa é; as linhas de `user_permissions` dizem
-- o que ela pode. Os dois juntos e não só o papel porque a regra pedida é
-- "marcar por usuário o que ele vê no app": com papel puro, liberar um item
-- para um vendedor só mudaria mexendo em código.
--
-- O papel continua valendo como padrão na criação da conta (o painel marca as
-- permissões do perfil) e como atalho para o admin, que passa por cima de
-- tudo. Depois disso quem manda é a linha em user_permissions — inclusive a
-- ausência dela.
--
-- Não há coluna "negar": permissão é lista branca. Tirar acesso é apagar a
-- linha, e conta nova sem linha nenhuma não vê nada além do login.
--
-- Rollback:
--   DROP TABLE IF EXISTS user_permissions;
--   ALTER TABLE users DROP COLUMN IF EXISTS role;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS role VARCHAR(20) NOT NULL DEFAULT 'vendedor';

-- As contas que já existem são de vendedor ou de empresa, e o que separa as
-- duas é o vínculo em user_integrations - a tabela users não distingue.
UPDATE users u
   SET role = 'empresa'
 WHERE EXISTS (
   SELECT 1 FROM user_integrations i
    WHERE i.user_id = u.id AND i.type = 'company'
 );

CREATE INDEX IF NOT EXISTS users_role_index ON users (role);

CREATE TABLE IF NOT EXISTS user_permissions (
  id         BIGSERIAL   PRIMARY KEY,
  user_id    BIGINT      NOT NULL
    REFERENCES users (id) ON DELETE CASCADE,
  -- Chave do catálogo em src/modules/admin/permissions.catalog.ts. Texto e não
  -- FK para uma tabela de permissões: o catálogo nasce e morre com o código do
  -- app, então mantê-lo no banco daria duas fontes de verdade para sincronizar.
  permission VARCHAR(60) NOT NULL,
  created_at TIMESTAMP(0) NOT NULL DEFAULT NOW(),

  CONSTRAINT user_permissions_user_id_permission_unique UNIQUE (user_id, permission)
);

-- O guard lê "as permissões deste usuário" a cada requisição autenticada.
CREATE INDEX IF NOT EXISTS user_permissions_user_id_index
  ON user_permissions (user_id);

-- Carga inicial: quem já tem conta ganha o conjunto do seu perfil.
--
-- Sem isto, no dia do deploy toda conta ficaria com zero permissões e todo
-- vendedor levaria 403 em tudo — lista branca é assim por definição.
--
-- A lista abaixo é uma cópia de PERMISSOES_DO_PERFIL do dia da migração, e é
-- para ficar congelada mesmo: é backfill de uma vez só, não a regra viva. Quem
-- manda a partir daqui é o catálogo em src/modules/admin/permissions.catalog.ts
-- e o que o painel gravar. Admin não aparece aqui porque o guard libera pelo
-- papel.
INSERT INTO user_permissions (user_id, permission)
SELECT u.id, p.permission
  FROM users u
  JOIN (
    VALUES
      ('vendedor', 'catalogo.ver'),
      ('vendedor', 'clientes.ver'),
      ('vendedor', 'clientes.editar'),
      ('vendedor', 'pedidos.ver'),
      ('vendedor', 'pedidos.criar'),
      ('vendedor', 'agenda.ver'),
      ('vendedor', 'agenda.editar'),
      ('vendedor', 'checkin.ver'),
      ('vendedor', 'checkin.registrar'),
      ('vendedor', 'cadastro_visita.ver'),
      ('vendedor', 'cadastro_visita.criar'),
      ('vendedor', 'dashboard.ver'),
      ('vendedor', 'negociacoes.ver'),
      ('empresa',  'catalogo.ver'),
      ('empresa',  'clientes.ver'),
      ('empresa',  'pedidos.ver'),
      ('empresa',  'pedidos.criar'),
      ('empresa',  'dashboard.ver')
  ) AS p(role, permission) ON p.role = u.role
ON CONFLICT ON CONSTRAINT user_permissions_user_id_permission_unique DO NOTHING;

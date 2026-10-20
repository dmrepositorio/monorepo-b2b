-- Agente de orçamento do vendedor.
--
-- Tabela nova não precisa: os trabalhos do agente vivem em memória (duram
-- minutos) e a chave do OpenRouter e o modelo vão para `settings`, que já é
-- chave/valor.
--
-- O que precisa é a permissão `orcamento.agente.usar` nas contas que JÁ
-- existem. PERMISSOES_DO_PERFIL só vale na criação da conta; sem este insert
-- nenhum vendedor de hoje veria o agente até alguém marcar um por um no painel.
-- Admin não precisa de linha: o guard libera pelo papel.
--
-- O modelo padrão já fica gravado para o agente funcionar assim que a chave
-- for colada no painel. `do nothing` não pisa no modelo escolhido depois.

INSERT INTO user_permissions (user_id, permission)
SELECT id, 'orcamento.agente.usar'
  FROM users
 WHERE role IN ('vendedor', 'gestor')
ON CONFLICT (user_id, permission) DO NOTHING;

INSERT INTO settings (chave, valor)
VALUES ('agente_modelo', 'anthropic/claude-haiku-5.5')
ON CONFLICT (chave) DO NOTHING;

-- Rollback:
-- DELETE FROM user_permissions WHERE permission = 'orcamento.agente.usar';
-- DELETE FROM settings WHERE chave IN ('agente_modelo', 'openrouter_api_key');

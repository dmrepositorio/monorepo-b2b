-- Revisão do rascunho, para separar REENVIO de RE-SINCRONIZAÇÃO.
--
-- Só o uuid não basta. Ele responde "é o mesmo rascunho?", mas o app precisa
-- de duas coisas diferentes do servidor:
--
--   • reenvio      -> a rede caiu, mandei de novo o MESMO conteúdo.
--                     Resposta certa: devolver o pedido que já existe.
--   • re-sincronia -> o vendedor editou o rascunho offline.
--                     Resposta certa: refazer o pedido no ERP.
--
-- Sem o número da revisão as duas chegam idênticas, e o servidor teria que
-- escolher entre nunca atualizar (perde a edição) ou sempre refazer (o reenvio
-- de rede viraria um pedido novo a cada timeout).
--
-- O app incrementa a cada edição do rascunho. Revisão menor ou igual à gravada
-- é reenvio; maior é edição.

ALTER TABLE order_submissions
    ADD COLUMN IF NOT EXISTS revisao INTEGER NOT NULL DEFAULT 0;

-- Rollback:
-- ALTER TABLE order_submissions DROP COLUMN IF EXISTS revisao;

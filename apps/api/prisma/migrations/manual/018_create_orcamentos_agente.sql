-- Orçamentos do agente que já terminaram, para o vendedor voltar a eles.
--
-- O agente roda em memória (o trabalho dura minutos); quando termina, a lista
-- vem para cá. A tela mostra os orçamentos pelo nome do arquivo, e o vendedor
-- abre um para marcar itens e mandar ao carrinho.
--
-- `itens` guarda o resultado inteiro (produto, preço do cliente e opções das
-- dúvidas) como saiu da busca: abrir de novo não refaz 500 consultas.

CREATE TABLE IF NOT EXISTS orcamentos_agente (
    id          UUID         PRIMARY KEY,
    user_id     BIGINT       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    nome        VARCHAR(255) NOT NULL,
    codparc     INTEGER,
    itens       JSONB        NOT NULL,
    created_at  TIMESTAMP(0) NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS orcamentos_agente_user_id_created_at_index
    ON orcamentos_agente (user_id, created_at DESC);

-- Rollback:
-- DROP TABLE IF EXISTS orcamentos_agente;

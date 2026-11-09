-- Pedidos de exclusão de dados (página pública exigida pela Google Play).
--
-- O visitante informa CNPJ, e-mail e responsável em /excluir-dados na loja;
-- o painel lista os pedidos e marca quando a exclusão foi feita. A linha não
-- é apagada ao concluir: é a prova de que o pedido foi atendido.

CREATE TABLE IF NOT EXISTS exclusao_dados (
    id           BIGSERIAL    PRIMARY KEY,
    cnpj         VARCHAR(14)  NOT NULL,
    email        VARCHAR(180) NOT NULL,
    responsavel  VARCHAR(120) NOT NULL,
    concluido_em TIMESTAMP(0),
    created_at   TIMESTAMP(0) NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS exclusao_dados_created_at_index ON exclusao_dados (created_at DESC);

-- Rollback:
-- DROP TABLE IF EXISTS exclusao_dados;

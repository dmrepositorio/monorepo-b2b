-- Favorito de produto do usuário logado — o coração na Pesquisa e na PDP.
--
-- Por que existe uma tabela em vez de perguntar ao ERP:
--
--   • O Sankhya não tem onde guardar isso. Não há tabela de favorito, nem
--     campo em TGFPRO, nem view. Criar uma no dicionário exigiria mexer no
--     Oracle da casa, e o favorito não é dado de negócio do ERP: é preferência
--     da conta, some se a pessoa desmarcar, e não entra em pedido nem em
--     relatório fiscal.
--   • A regra do resto do projeto: o que o ERP tem vem do Sankhya; o que ele
--     não tem vem do Prisma. Aqui o ERP não tem.
--
-- Por que por `user_id` e não por vendedor ou por empresa:
--
--   • O coração é da sessão. Dois vendedores na mesma carteira não compartilham
--     a lista; a empresa B2B e o vendedor dela também não. A conta local
--     (`users`) já é a identidade da sessão, então o FK aponta para ela.
--   • `ON DELETE CASCADE`: apagou a conta, some o favorito. Não há o que
--     herdar — a próxima conta começa vazia.
--
-- `codprod` não tem FK. O produto vive no Oracle (TGFPRO); o Postgres local
-- não tem a tabela. O código sozinho basta: quem monta a tela já tem o produto
-- (listagem ou detalhe) e só precisa saber se o coração está marcado.
--
-- Unique composta: marcar de novo o mesmo produto não cria segunda linha.
-- Índice por `user_id`: a listagem é sempre "os meus", nunca "quem favoritou
-- este produto".

CREATE TABLE IF NOT EXISTS product_favorites (
    id         BIGSERIAL    PRIMARY KEY,
    user_id    BIGINT       NOT NULL
        REFERENCES users (id) ON DELETE CASCADE,
    codprod    INTEGER      NOT NULL,
    created_at TIMESTAMP(0) NOT NULL DEFAULT NOW(),

    CONSTRAINT product_favorites_user_id_codprod_unique UNIQUE (user_id, codprod)
);

-- "Os favoritos deste usuário" — a única consulta da tela.
CREATE INDEX IF NOT EXISTS product_favorites_user_id_index
    ON product_favorites (user_id);

-- Rollback:
-- DROP TABLE IF EXISTS product_favorites;

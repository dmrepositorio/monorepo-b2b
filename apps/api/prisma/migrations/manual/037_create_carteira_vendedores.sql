-- Carteira dos vendedores no B2B.
--
-- Os clientes são lidos direto do Sankhya (loadRecords pela API Gateway):
-- a carteira de cada vendedor é CODVEND ou CODASSESSOR no ERP, e o promotor
-- (TGFVEN.TIPVEND = 'P') vê todos. Aqui fica só o que o ERP padrão não tem:
-- liberar a base inteira a um vendedor que não é promotor no cadastro.

CREATE TABLE IF NOT EXISTS carteira_vendedores (
    codvend         INTEGER      NOT NULL PRIMARY KEY,
    todos_clientes  BOOLEAN      NOT NULL DEFAULT FALSE,
    alterado_por    BIGINT,
    updated_at      TIMESTAMP(0) NOT NULL DEFAULT NOW()
);

-- Rollback:
-- DROP TABLE IF EXISTS carteira_vendedores;

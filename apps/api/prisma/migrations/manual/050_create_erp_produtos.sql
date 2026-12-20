-- Espelho dos produtos do ERP lidos pela API Gateway do Sankhya
-- (CRUDServiceProvider.loadRecords nas entidades padrão Produto, Excecao,
-- TabelaPreco, CodigoBarras e RelacionamentoParceiroProduto).
--
-- Existe porque a busca de produtos é interativa: pelo loadRecords ela levava
-- de 3,9 s a 7,4 s por página no sandbox (medido em 18/12/2026), contra
-- dezenas de milissegundos aqui. Só os ativos de revenda (ATIVO = 'S' e
-- USOPROD = 'R') ficam na tabela. Preço do cliente, saldo e unidades
-- continuam ao vivo no ERP.
--
-- `busca` é DESCRPROD, MARCA, REFERENCIA e REFFORN em maiúsculas e sem
-- acento; `codigos` junta referência, código do fornecedor (TGFPAP) e códigos
-- de barras (TGFBAR e TGFPAP) sem ponto, traço, barra e espaço — os mesmos
-- campos que a busca antiga pesquisava no Oracle.
-- `preco_base` é o preço da tabela 0 vigente (TGFEXC), base da carga offline.
-- `atualizado_em` só muda quando o conteúdo muda: é o que o `desde` da carga
-- offline compara.
-- Campos AD_* não entram.

CREATE TABLE IF NOT EXISTS erp_produtos (
    codprod         INTEGER       NOT NULL PRIMARY KEY,
    origem          VARCHAR(300)  NOT NULL,
    descrprod       VARCHAR(300),
    referencia      VARCHAR(100),
    refforn         VARCHAR(100),
    marca           VARCHAR(100),
    codvol          VARCHAR(10),
    agrupmin        NUMERIC(18,4),
    impoe_agrup     BOOLEAN       NOT NULL DEFAULT FALSE,
    codgrupoprod    INTEGER,
    preco_base      NUMERIC(18,6),
    descr_norm      VARCHAR(300)  NOT NULL DEFAULT '',
    marca_norm      VARCHAR(100)  NOT NULL DEFAULT '',
    busca           TEXT          NOT NULL DEFAULT '',
    codigos         TEXT          NOT NULL DEFAULT '',
    alterado_erp    VARCHAR(19),
    atualizado_em   TIMESTAMP(0)  NOT NULL DEFAULT NOW(),
    sincronizado_em TIMESTAMP(0)  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS erp_produtos_origem_idx ON erp_produtos (origem);
CREATE INDEX IF NOT EXISTS erp_produtos_grupo_idx ON erp_produtos (codgrupoprod);
CREATE INDEX IF NOT EXISTS erp_produtos_descr_idx ON erp_produtos (descr_norm, codprod);
CREATE INDEX IF NOT EXISTS erp_produtos_atualizado_idx ON erp_produtos (atualizado_em);

-- Rollback:
-- DROP TABLE IF EXISTS erp_produtos;

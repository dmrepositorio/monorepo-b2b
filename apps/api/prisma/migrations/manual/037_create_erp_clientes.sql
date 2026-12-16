-- Espelho dos clientes do ERP lidos pela API Gateway do Sankhya (REST,
-- GET /v1/parceiros/clientes), e a carteira dos vendedores no B2B.
--
-- A API não filtra por nome, CNPJ nem cidade: a busca do app, da loja e do
-- painel é feita aqui. `busca` guarda nome, razão social, cidade e CNPJ/CPF
-- em maiúsculas e sem acento; o índice trigram atende o LIKE '%palavra%'.
--
-- `origem` identifica o Gateway (ambiente + Client ID), como em
-- erp_vendedores. `removido_no_erp` marca quem sumiu do ERP na carga completa.
-- Campos AD_* não entram.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS erp_clientes (
    codparc          INTEGER       NOT NULL PRIMARY KEY,
    origem           VARCHAR(300)  NOT NULL,
    nomeparc         VARCHAR(200),
    razaosocial      VARCHAR(200),
    cgc_cpf          VARCHAR(20),
    tippessoa        CHAR(1),
    ativo            BOOLEAN       NOT NULL DEFAULT TRUE,
    cliente          BOOLEAN       NOT NULL DEFAULT TRUE,
    fornecedor       BOOLEAN       NOT NULL DEFAULT FALSE,
    bloqueado        BOOLEAN       NOT NULL DEFAULT FALSE,
    email            VARCHAR(200),
    emailnfe         VARCHAR(300),
    telefone         VARCHAR(30),
    identinscestad   VARCHAR(30),
    codvend          INTEGER,
    codassessor      INTEGER,
    codtab           INTEGER,
    codreg           INTEGER,
    codemppref       INTEGER,
    limite_credito   NUMERIC(15,2),
    cep              VARCHAR(10),
    codend           INTEGER,
    codbai           INTEGER,
    codcid           INTEGER,
    numend           VARCHAR(20),
    complemento      VARCHAR(100),
    logradouro       VARCHAR(150),
    bairro           VARCHAR(100),
    cidade           VARCHAR(100),
    uf               CHAR(2),
    codigo_ibge      VARCHAR(10),
    latitude         VARCHAR(30),
    longitude        VARCHAR(30),
    observacoes      TEXT,
    alterado_no_erp  TIMESTAMP(0),
    busca            TEXT          NOT NULL DEFAULT '',
    nome_ordem       VARCHAR(200)  NOT NULL DEFAULT '',
    removido_no_erp  BOOLEAN       NOT NULL DEFAULT FALSE,
    sincronizado_em  TIMESTAMP(0)  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS erp_clientes_origem_idx ON erp_clientes (origem);
CREATE INDEX IF NOT EXISTS erp_clientes_codvend_idx ON erp_clientes (codvend);
CREATE INDEX IF NOT EXISTS erp_clientes_codassessor_idx ON erp_clientes (codassessor);
CREATE INDEX IF NOT EXISTS erp_clientes_cgc_cpf_idx ON erp_clientes (cgc_cpf);
CREATE INDEX IF NOT EXISTS erp_clientes_nome_ordem_idx ON erp_clientes (nome_ordem, codparc);
CREATE INDEX IF NOT EXISTS erp_clientes_busca_trgm_idx ON erp_clientes USING gin (busca gin_trgm_ops);

-- Carteira no B2B. Por padrão o vendedor vê os clientes em que é vendedor
-- (CODVEND) ou assessor (CODASSESSOR) no ERP. `todos_clientes` libera a base
-- inteira (o promotor, que antes vinha de campo próprio da Social).
CREATE TABLE IF NOT EXISTS carteira_vendedores (
    codvend         INTEGER      NOT NULL PRIMARY KEY,
    todos_clientes  BOOLEAN      NOT NULL DEFAULT FALSE,
    alterado_por    BIGINT,
    updated_at      TIMESTAMP(0) NOT NULL DEFAULT NOW()
);

-- Rollback:
-- DROP TABLE IF EXISTS carteira_vendedores;
-- DROP TABLE IF EXISTS erp_clientes;

-- Peso e medidas dos produtos no espelho (erp_produtos), para o frete
-- (conectores de pacote e fórmulas com PESO) e a tela "Produtos sem peso".
-- Lidos do Produto (TGFPRO) pelo loadRecords da API Gateway na mesma
-- sincronização do espelho: PESOBRUTO e PESOLIQ em kg, ALTURA, LARGURA e
-- ESPESSURA em mm, como no cadastro do ERP. Zero ou vazio no ERP = NULL.
--
-- `medidas_lidas` diz se a linha já passou por uma sincronização com estes
-- campos: as linhas antigas ficam FALSE até a próxima carga (completa ou de
-- alterações), e a tela não as conta como "sem peso".

ALTER TABLE erp_produtos
    ADD COLUMN IF NOT EXISTS pesobruto      NUMERIC(14, 4),
    ADD COLUMN IF NOT EXISTS pesoliq        NUMERIC(14, 4),
    ADD COLUMN IF NOT EXISTS altura         NUMERIC(14, 4),
    ADD COLUMN IF NOT EXISTS largura        NUMERIC(14, 4),
    ADD COLUMN IF NOT EXISTS espessura      NUMERIC(14, 4),
    ADD COLUMN IF NOT EXISTS medidas_lidas  BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS erp_produtos_sem_peso_idx
    ON erp_produtos (codgrupoprod, codprod)
    WHERE medidas_lidas AND pesobruto IS NULL;

-- Rollback:
-- DROP INDEX IF EXISTS erp_produtos_sem_peso_idx;
-- ALTER TABLE erp_produtos DROP COLUMN IF EXISTS pesobruto, DROP COLUMN IF EXISTS pesoliq,
--   DROP COLUMN IF EXISTS altura, DROP COLUMN IF EXISTS largura,
--   DROP COLUMN IF EXISTS espessura, DROP COLUMN IF EXISTS medidas_lidas;

-- O orçamento vai para o banco quando começa, não só quando termina.
--
-- Antes o trabalho em andamento vivia só em memória: um deploy no meio dos
-- minutos de processamento perdia o orçamento, e o que falhava sumia da lista.
-- Agora a linha nasce como `processando` com as linhas do pedido; termina como
-- `pronto` (com os itens) ou `erro`. Na subida, a API retoma as `processando`.
--
-- `linhas` só serve para retomar: é limpa quando o orçamento fica pronto.

ALTER TABLE orcamentos_agente
    ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'pronto',
    ADD COLUMN IF NOT EXISTS erro   TEXT,
    ADD COLUMN IF NOT EXISTS linhas JSONB,
    ADD COLUMN IF NOT EXISTS codemp INTEGER;

ALTER TABLE orcamentos_agente ALTER COLUMN itens SET DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS orcamentos_agente_status_index
    ON orcamentos_agente (status) WHERE status = 'processando';

-- Rollback:
-- DROP INDEX IF EXISTS orcamentos_agente_status_index;
-- ALTER TABLE orcamentos_agente ALTER COLUMN itens DROP DEFAULT;
-- ALTER TABLE orcamentos_agente DROP COLUMN codemp, DROP COLUMN linhas,
--     DROP COLUMN erro, DROP COLUMN status;

-- Pedido pela API Gateway (#14): o que ia em campos AD_* da Social no
-- cabeçalho do pedido passa a ficar no B2B, junto do envio.
--
-- origem              vendedor | empresa (era AD_ORIGEM)
-- codparc, codvend    dono do pedido, para listar os não enviados sem ir ao ERP
-- nunota_principal    pedido principal de um complemento (era AD_NUPEDPRI/AD_PEDCOMP)
-- aguarda_complemento principal marcado "Aguarda Complemento" (era AD_AGUARDCOMPL)
-- enviado_em          quando o vendedor/cliente confirmou o envio (ou o pagamento
--                     online foi aprovado). Nulo = ainda editável (era AD_OFFLINE='S').

ALTER TABLE order_submissions ADD COLUMN IF NOT EXISTS origem VARCHAR(10);
ALTER TABLE order_submissions ADD COLUMN IF NOT EXISTS codparc INTEGER;
ALTER TABLE order_submissions ADD COLUMN IF NOT EXISTS codvend INTEGER;
ALTER TABLE order_submissions ADD COLUMN IF NOT EXISTS nunota_principal INTEGER;
ALTER TABLE order_submissions ADD COLUMN IF NOT EXISTS aguarda_complemento BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE order_submissions ADD COLUMN IF NOT EXISTS enviado_em TIMESTAMP(0);

CREATE INDEX IF NOT EXISTS order_submissions_nunota_idx ON order_submissions (nunota);
CREATE INDEX IF NOT EXISTS order_submissions_pendentes_idx
    ON order_submissions (codparc, codvend) WHERE enviado_em IS NULL AND nunota IS NOT NULL;

-- Rollback:
-- DROP INDEX IF EXISTS order_submissions_pendentes_idx;
-- DROP INDEX IF EXISTS order_submissions_nunota_idx;
-- ALTER TABLE order_submissions DROP COLUMN IF EXISTS enviado_em, DROP COLUMN IF EXISTS aguarda_complemento,
--   DROP COLUMN IF EXISTS nunota_principal, DROP COLUMN IF EXISTS codvend, DROP COLUMN IF EXISTS codparc,
--   DROP COLUMN IF EXISTS origem;

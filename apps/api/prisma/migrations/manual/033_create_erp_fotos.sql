-- Controle da cópia das fotos do cadastro de produtos do ERP (TGFPRO.IMAGEM)
-- para o armazenamento S3 da integração.
--
-- Guarda o que já foi copiado para a rotina enviar só o que mudou: tamanho do
-- arquivo no ERP e o DTALTER do produto, como texto YYYYMMDDHH24MISS.
-- `object_key` nulo marca arquivo que não é imagem conhecida (não tenta de
-- novo até mudar no ERP).
--
-- `erp` é o endereço do ERP de onde a foto veio. O mesmo CODPROD em outro ERP
-- é outro produto: trocar de ERP no painel recomeça a cópia do zero.

CREATE TABLE IF NOT EXISTS erp_fotos (
    codprod     INTEGER      NOT NULL PRIMARY KEY,
    erp         VARCHAR(255) NOT NULL,
    bytes       INTEGER      NOT NULL,
    alterado    VARCHAR(14),
    mime        VARCHAR(40),
    object_key  VARCHAR(255),
    copiado_em  TIMESTAMP(0) NOT NULL DEFAULT NOW()
);

-- Rollback:
-- DROP TABLE IF EXISTS erp_fotos;

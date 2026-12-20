-- Cópia das fotos do ERP pela API Gateway (imagens alternativas do produto,
-- TGFIMAL): `alterado` passa a guardar a assinatura das imagens do produto
-- ("NUIMG:DHALTER,..."), que não cabe em 14 caracteres. `erp` passa a
-- identificar o Gateway (ambiente + Client ID), como os outros espelhos.

ALTER TABLE erp_fotos ALTER COLUMN alterado TYPE VARCHAR(1000);
ALTER TABLE erp_fotos ALTER COLUMN erp TYPE VARCHAR(300);

-- Rollback (só se nenhuma assinatura passar de 14/255 caracteres):
-- ALTER TABLE erp_fotos ALTER COLUMN alterado TYPE VARCHAR(14);
-- ALTER TABLE erp_fotos ALTER COLUMN erp TYPE VARCHAR(255);

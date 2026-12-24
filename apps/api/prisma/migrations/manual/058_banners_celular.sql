-- Versão de celular da arte do banner (#58). Opcional: sem ela, o celular
-- mostra a arte do computador inteira. Aditiva: a API anterior ignora a coluna.
ALTER TABLE banners ADD COLUMN IF NOT EXISTS object_key_celular VARCHAR(255);

-- Rollback:
-- ALTER TABLE banners DROP COLUMN IF EXISTS object_key_celular;

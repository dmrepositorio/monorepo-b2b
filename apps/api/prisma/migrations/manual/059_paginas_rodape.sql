-- Páginas no rodapé da loja (#60): marcar quais páginas aparecem no rodapé e em
-- que ordem. Aditiva: a API anterior ignora as colunas e o padrão (no_rodape
-- falso) deixa a página fora do rodapé, como antes.
ALTER TABLE paginas ADD COLUMN IF NOT EXISTS no_rodape BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE paginas ADD COLUMN IF NOT EXISTS ordem SMALLINT NOT NULL DEFAULT 0;

-- Rollback:
-- ALTER TABLE paginas DROP COLUMN IF EXISTS no_rodape;
-- ALTER TABLE paginas DROP COLUMN IF EXISTS ordem;

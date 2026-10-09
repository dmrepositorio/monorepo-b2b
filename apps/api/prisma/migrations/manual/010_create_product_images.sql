-- Índice das fotos de produto que vivem no bucket público do MinIO.
--
-- Por que existe uma tabela em vez de ler o ERP:
--
--   • AD_IMGPRODUTOS **não é catálogo, é fila de exportação**. A linha é
--     inserida, a imagem sobe para o storage e a linha some. Medido em
--     24/08/2026: a tabela tinha 2 linhas (1 produto) enquanto o bucket já
--     tinha 64.740 imagens. Produto 115504 tem foto no storage e nenhuma
--     linha na tabela. Fazer join com ela devolveria quase nada.
--   • A fonte de verdade é o bucket `social-distribuidora`, prefixo
--     `Img_Produtos/`, em storage-s3.socialdistribuidora.com.br. Leitura e
--     listagem são públicas.
--
-- Por que não montar a URL no front em vez de indexar:
--
--   • Só ~34% dos produtos ativos de revenda têm foto (681 de 2.000
--     amostrados, contra 166.962 ativos). Montar a URL no cliente faria dois
--     terços dos cards dispararem um 404 e renderizarem <img> quebrada — ruim
--     para o usuário e para a indexação do catálogo público.
--   • A PDP tem galeria. Sem índice não há como saber quantas fotos o produto
--     tem: a distribuição vai de 1 (21.994 produtos) a 12.
--
-- `object_key` é guardado em vez de derivado de codprod+indice porque o
-- nome nem sempre segue o padrão: 93 das 64.740 chaves fogem dele
-- (`01.png`, `032020-1.png`, `103033__1.png`). Derivar quebraria nesses casos
-- e em qualquer mudança futura de extensão.
--
-- `etag` e `bytes` vêm da própria listagem do S3 e servem para o sync saber o
-- que mudou sem baixar a imagem.
--
-- `sincronizado_em` é o carimbo da última varredura que viu a chave. É o que
-- permite apagar as fotos removidas do bucket: ao fim de um sync completo,
-- some quem ficou com carimbo anterior ao início da rodada.

CREATE TABLE IF NOT EXISTS product_images (
    codprod         INTEGER      NOT NULL,
    indice          SMALLINT     NOT NULL,
    object_key      VARCHAR(255) NOT NULL,
    bytes           INTEGER,
    etag            VARCHAR(64),
    modificado_em   TIMESTAMP(0),
    sincronizado_em TIMESTAMP(0) NOT NULL DEFAULT NOW(),
    PRIMARY KEY (codprod, indice)
);

-- A varredura de limpeza pergunta "quem não foi visto nesta rodada".
CREATE INDEX IF NOT EXISTS product_images_sincronizado_em_index
    ON product_images (sincronizado_em);

-- Rollback:
-- DROP TABLE IF EXISTS product_images;

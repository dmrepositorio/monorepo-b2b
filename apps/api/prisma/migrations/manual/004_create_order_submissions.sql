-- Idempotência do envio de pedido.
--
-- O vendedor monta o pedido offline; o app envia quando a rede volta. Se a
-- resposta se perder num timeout — e a criação leva ~10s, com o ERP calculando
-- imposto — o app reenvia e o ERP grava DOIS pedidos. Não há como desfazer
-- depois sem intervenção manual.
--
-- A trava é o `uuid` gerado no aparelho, uma vez, quando o rascunho nasce. Ele
-- viaja em todo reenvio, então o segundo POST cai na unique e devolve o NUNOTA
-- do primeiro em vez de criar outro.
--
-- `nunota` nasce NULO de propósito: a linha é reservada ANTES de chamar o ERP.
-- Fosse gravada depois, duas tentativas simultâneas passariam as duas pela
-- consulta e criariam dois pedidos — a janela é justamente os ~10s da chamada.
-- Nulo significa "envio em andamento"; preenchido, "já gravou, eis o número".

CREATE TABLE IF NOT EXISTS order_submissions (
    id         BIGSERIAL   PRIMARY KEY,
    uuid       VARCHAR(64) NOT NULL,
    nunota     INTEGER,
    created_at TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS order_submissions_uuid_unique
    ON order_submissions (uuid);

-- Rollback:
-- DROP TABLE IF EXISTS order_submissions;

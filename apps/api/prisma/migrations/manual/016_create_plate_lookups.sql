-- Resposta da APIBrasil por placa, para não pagar a mesma consulta duas vezes.
--
-- Existe porque cada consulta custa saldo real e o cache era só em memória:
-- todo deploy ou restart do container zerava o Map, e a placa já paga voltava
-- a ser cobrada. Marca, modelo, ano e chassi de uma placa não mudam, então a
-- linha não expira.
--
-- `placa` é a chave já normalizada (7 caracteres, maiúsculas, sem hífen):
-- "abc-1234", "ABC1234" e "ABC 1234" são a mesma consulta.
--
-- `payload` guarda a resposta crua, não a formatada: assim dá para corrigir o
-- mapeamento sem gastar consulta de novo.

CREATE TABLE IF NOT EXISTS plate_lookups (
    placa      VARCHAR(7)   PRIMARY KEY,
    payload    JSONB        NOT NULL,
    created_at TIMESTAMP(0) NOT NULL DEFAULT NOW()
);

-- Rollback:
-- DROP TABLE IF EXISTS plate_lookups;

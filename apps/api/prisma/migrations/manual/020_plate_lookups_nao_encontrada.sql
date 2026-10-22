-- Placa que a APIBrasil devolve como não encontrada também fica guardada.
--
-- Sem isso, cada nova tentativa da mesma placa inexistente era outra consulta
-- paga. A linha guarda a mensagem em `erro` e vale por 7 dias (a placa pode
-- entrar na base depois); a consulta seguinte a esse prazo regrava a linha.
-- Falha de instabilidade (502/503) não é guardada: vale tentar de novo.

ALTER TABLE plate_lookups ADD COLUMN IF NOT EXISTS erro VARCHAR(255);

-- Rollback:
-- DELETE FROM plate_lookups WHERE erro IS NOT NULL;
-- ALTER TABLE plate_lookups DROP COLUMN erro;

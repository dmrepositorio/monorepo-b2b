-- Coordenada do endereço do cliente, para validar o check-in.
--
-- Por que existe uma tabela em vez de perguntar ao Google toda vez:
--
--   • A validação é OFFLINE. O vendedor chega no cliente sem sinal, então a
--     coordenada precisa ter sido baixada antes, na carga da manhã.
--   • Geocodificar custa. São ~30 mil clientes ativos; refazer a cada carga
--     seria pagar a mesma resposta todo dia.
--   • O endereço quase não muda. Guardar uma vez e reusar é o comportamento
--     certo, não uma otimização.
--
-- `origem` diz de onde veio a coordenada, e isso importa na hora de julgar um
-- check-in reprovado:
--
--   cadastro  -> TGFPAR.LATITUDE/LONGITUDE, preenchido por alguém da casa.
--                É a mais confiável e não custou consulta.
--   google    -> geocodificada do endereço completo (rua, número, cidade).
--                Precisão de porta na cidade grande, de rua no interior.
--   falhou    -> o endereço não resolveu. Guardado assim de propósito: sem
--                isso o mesmo endereço ruim seria consultado (e cobrado) toda
--                carga. `erro` guarda o motivo para dar para consertar depois.
--
-- `endereco` guarda o texto que foi geocodificado. Se o cadastro do cliente
-- mudar de rua, o texto muda e a linha é refeita — senão o check-in ficaria
-- validando contra o endereço antigo.

CREATE TABLE IF NOT EXISTS customer_geo (
    codparc     INTEGER      NOT NULL PRIMARY KEY,
    latitude    NUMERIC(10, 7),
    longitude   NUMERIC(10, 7),
    origem      VARCHAR(20)  NOT NULL,
    endereco    VARCHAR(255),
    erro        VARCHAR(255),
    created_at  TIMESTAMP(0) NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMP(0) NOT NULL DEFAULT NOW()
);

-- A carga pede "o que falta geocodificar desta carteira": o índice serve a
-- essa varredura.
CREATE INDEX IF NOT EXISTS customer_geo_origem_index ON customer_geo (origem);

-- Rollback:
-- DROP TABLE IF EXISTS customer_geo;

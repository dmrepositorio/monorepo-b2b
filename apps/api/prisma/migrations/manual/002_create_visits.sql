-- Agenda de visitas do vendedor.
--
-- Fica local porque as tabelas de agenda do Sankhya não comportam o que a
-- tela precisa:
--
--   AD_AGENDAPROMOTOR    -> NUAGENDA, CODUSU, DTINICIO, DTFIM, SITUACAO
--   AD_AGPROMCOMPROMISSO -> SEQCOMP, NUAGENDA, DTCOMP, CODCID
--
-- Ou seja: data + cidade. Não há coluna de cliente, telefone nem hora, e o
-- SITUACAO fica na agenda (período), não no compromisso — então "concluir uma
-- visita" não é representável lá. Ambas sem uso desde 2019.
--
-- Tabela nova e isolada: não altera nada que a API Laravel antiga leia.
--
-- Rollback:
--   DROP TABLE IF EXISTS visits;

CREATE TABLE IF NOT EXISTS visits (
  id            BIGSERIAL    PRIMARY KEY,
  seller_code   INTEGER      NOT NULL,
  customer_name VARCHAR(100) NOT NULL,
  phone         VARCHAR(20),
  scheduled_at  TIMESTAMP(0) NOT NULL,
  status        VARCHAR(20)  NOT NULL DEFAULT 'scheduled',
  notes         VARCHAR(255),
  created_at    TIMESTAMP(0) NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMP(0) NOT NULL DEFAULT NOW()
);

-- A tela sempre filtra por vendedor e ordena por data.
CREATE INDEX IF NOT EXISTS visits_seller_code_scheduled_at_index
  ON visits (seller_code, scheduled_at);

-- Cadastro de cliente levantado em visita — o "VISITAS CLIENTES SOCIAL
-- DISTRIBUIDORA", que até agora era um Google Forms.
--
-- Vive só aqui, no Postgres. Não vai para o Sankhya: é ficha de levantamento,
-- não cadastro de parceiro. O que o vendedor traz da rua (CNPJ, contatos,
-- fotos da fachada) é material de triagem, e boa parte nem vira cliente. O ERP
-- também não tem tabela para isso, e criar uma exigiria mexer no dicionário.
--
-- Quem preencheu não é campo do formulário: sai da sessão. O formulário
-- original tinha "Promotor" e "Consultor direcionado" porque uma pessoa
-- preenchia e direcionava para outra; aqui promotor e consultor são a mesma
-- pessoa — o vendedor logado no app. Por isso seller_code/seller_name são
-- gravados a partir do login, e não digitados.
--
-- seller_name fica junto do seller_code de propósito: o código sozinho vira
-- um número órfão em relatório, e o nome do vendedor no dia do cadastro não é
-- o mesmo que o nome dele daqui a dois anos.
--
-- Rollback:
--   DROP TABLE IF EXISTS visit_registration_fotos;
--   DROP TABLE IF EXISTS visit_registrations;

CREATE TABLE IF NOT EXISTS visit_registrations (
  id                     BIGSERIAL     PRIMARY KEY,
  seller_code            INTEGER       NOT NULL,
  seller_name            VARCHAR(120)  NOT NULL,
  codigo_cliente         VARCHAR(30)   NOT NULL,
  regiao                 VARCHAR(40)   NOT NULL,
  cidade                 VARCHAR(80)   NOT NULL,
  -- Só dígitos. A máscara é coisa da tela; comparar CNPJ formatado não presta.
  cnpj                   VARCHAR(14)   NOT NULL,
  telefone_fixo          VARCHAR(20)   NOT NULL,
  celular                VARCHAR(20)   NOT NULL,
  email                  VARCHAR(120)  NOT NULL,
  responsavel_financeiro VARCHAR(120)  NOT NULL,
  -- novo | inativo | ativo
  tipo_cadastro          VARCHAR(10)   NOT NULL,
  -- "Contrato Social/ Req. Empresarial": sim/não vira booleano.
  contrato_social        BOOLEAN       NOT NULL,
  observacoes            VARCHAR(1000) NOT NULL,
  created_at             TIMESTAMP(0)  NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMP(0)  NOT NULL DEFAULT NOW()
);

-- A tela lista sempre "meus cadastros, do mais novo para o mais velho".
CREATE INDEX IF NOT EXISTS visit_registrations_seller_code_created_at_index
  ON visit_registrations (seller_code, created_at);

-- "Este CNPJ já foi levantado por alguém?" — a busca que evita o cadastro
-- duplicado chegando por dois vendedores diferentes.
CREATE INDEX IF NOT EXISTS visit_registrations_cnpj_index
  ON visit_registrations (cnpj);

-- Fotos da fachada e do interior. Tabela separada porque são até 10 por ficha,
-- e o formulário original já aceitava várias.
--
-- Só o ponteiro para o MinIO fica aqui; o arquivo mesmo mora no bucket. Sem os
-- metadados de antifraude do check-in (EXIF, hash, atraso): ali a foto é prova
-- de que o vendedor esteve na porta do cliente, aqui é ilustração da ficha.
CREATE TABLE IF NOT EXISTS visit_registration_fotos (
  id              BIGSERIAL    PRIMARY KEY,
  registration_id BIGINT       NOT NULL
    REFERENCES visit_registrations (id) ON DELETE CASCADE,
  object_key      VARCHAR(255) NOT NULL,
  mime            VARCHAR(60)  NOT NULL,
  bytes           INTEGER      NOT NULL,
  created_at      TIMESTAMP(0) NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS visit_registration_fotos_registration_id_index
  ON visit_registration_fotos (registration_id);

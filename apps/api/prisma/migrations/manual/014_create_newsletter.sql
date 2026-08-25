-- Quem se cadastrou na newsletter da vitrine.
--
-- Existe porque o formulário do rodapé da home já convida o visitante a
-- deixar o e-mail, e até agora esse dado não ia para lugar nenhum — o campo
-- existia no desenho e não gravava nada.
--
-- `email` é UNIQUE e guardado em minúsculas: quem se cadastra duas vezes (é o
-- caso comum, a pessoa esquece) não pode virar duas linhas, senão o disparo
-- manda o mesmo e-mail repetido.
--
-- `origem` diz de onde veio o cadastro. Hoje só existe o rodapé da home, mas
-- campanha e landing entram depois, e sem isso não dá para medir qual traz.
--
-- `descadastrado_em` em vez de apagar a linha: a lei exige poder provar que a
-- pessoa pediu para sair, e apagar destrói justamente essa prova. Quem
-- descadastrou volta a aparecer se se inscrever de novo.

CREATE TABLE IF NOT EXISTS newsletter (
    id               BIGSERIAL    PRIMARY KEY,
    nome             VARCHAR(120),
    email            VARCHAR(180) NOT NULL UNIQUE,
    origem           VARCHAR(40)  NOT NULL DEFAULT 'home',
    descadastrado_em TIMESTAMP(0),
    created_at       TIMESTAMP(0) NOT NULL DEFAULT NOW()
);

-- A listagem do painel é sempre "os mais recentes primeiro".
CREATE INDEX IF NOT EXISTS newsletter_created_at_index ON newsletter (created_at DESC);

-- Rollback:
-- DROP TABLE IF EXISTS newsletter;

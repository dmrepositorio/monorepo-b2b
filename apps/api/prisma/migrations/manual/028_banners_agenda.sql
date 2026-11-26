-- Agenda dos banners: quando a peça entra e quando sai do ar.
--
-- Nasceu com o popup da loja: campanha tem data para começar e para acabar, e
-- depender de alguém lembrar de ligar/desligar no painel na hora certa não
-- funciona (fim de semana, madrugada). Vale para qualquer espaço, não só o
-- popup — a faixa da home também tem campanha com prazo.
--
-- Os dois são opcionais: nulo em `inicia_em` = já está no ar; nulo em
-- `termina_em` = fica até alguém desligar. `ativo` continua mandando: peça
-- desligada não aparece mesmo dentro da agenda.
--
-- TIMESTAMPTZ porque o painel manda o horário de Brasília e a API roda em UTC;
-- sem fuso o "entra às 08:00" viraria 05:00.

ALTER TABLE banners ADD COLUMN IF NOT EXISTS inicia_em  TIMESTAMPTZ(0);
ALTER TABLE banners ADD COLUMN IF NOT EXISTS termina_em TIMESTAMPTZ(0);

-- Rollback:
-- ALTER TABLE banners DROP COLUMN IF EXISTS inicia_em;
-- ALTER TABLE banners DROP COLUMN IF EXISTS termina_em;

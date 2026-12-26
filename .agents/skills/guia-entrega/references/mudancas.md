# Solicitação de mudanças

Quando algo já combinado muda, registre o pedido num lugar só. O responsável pela entrega alinha a proposta com quem pediu, e o supervisor aprova.

## Quando usar

- Algo já combinado muda: prazo, escopo, critério de aceite ou a decisão de continuar.
- A mudança afeta uma entrega que já está na fila ou em andamento.
- Não use: Uma demanda nova entra pela fila de Produto, conforme a regra de entrada.
- Não use: Um incidente urgente segue a exceção SM-04, logo abaixo.

## SM-01 · Origem
- **Critério:** Identifique a entrega pelo nome, caminho, versão ou referência da mudança. Registre o acordo atual e o que motivou a revisão.

## SM-02 · Impacto
- **Critério:** Indique quem será afetado, o novo prazo se houver e os efeitos sobre dependências, segurança, dados e compatibilidade.

## SM-03 · Validação
- **Critério:** Registre o responsável pela entrega, o solicitante e o supervisor que aprova, os testes que comprovam a mudança e como voltar ao estado anterior.

## Etapas

- **Descreva o pedido (Solicitante):** Quem pediu a entrega pelo lado do produto compara o comportamento atual com o esperado. Exemplo: trocar a exportação imediata por processamento em fila.
- **Abra o registro (Responsável pela entrega):** Escolha uma das três formas e vincule os demais artefatos por referência.
- **Avalie o risco (Revisor):** Confira testes, efeito no prazo e a possibilidade de implantação gradual. Consulte o SEC-010 (modelagem de ameaças) e os controles LEG de dados pessoais que se aplicam.
- **Alinhe a proposta (Responsável pela entrega e solicitante):** Cheguem a uma proposta comum de prazo, escopo e testes. Registre o que ficou combinado.
- **Aprove ou recuse (Supervisor):** Registre aprovação, pedido de ajustes ou recusa, com data e motivo. Sem aprovação, vale o que já estava combinado.
- **Acompanhe o resultado (Equipe):** Se aprovada, acompanhe a execução, a versão e os testes. Se recusada ou cancelada, registre o impacto e avise as pessoas afetadas.

## Decisão

Guarde a proposta original e o histórico de decisões no mesmo registro. Para reabrir, acrescente uma revisão datada. A aprovação não libera a publicação: a versão segue as etapas do fluxo e o lançamento gradual.

## Modelo

- **Entrega, versão e referência:** Nome da Feature ou Atividade, versão atual e link da demanda.
- **Situação atual e mudança desejada:** Como funciona hoje e como deve funcionar.
- **Motivo, alternativas e impacto no prazo:** Por que mudar, o que mais foi considerado e o novo prazo.
- **Público, dependências e riscos:** Quem é afetado, de que serviços depende e o que pode dar errado.
- **Critérios de aceite, testes e reversão:** Como saber que funcionou e como voltar atrás.
- **Decisão, responsável, data e justificativa:** O que o responsável e o solicitante alinharam e a aprovação do supervisor.
- **Versão final, resultado e evidências:** Preencha depois da entrega: versão, resultado medido e links.

## Exemplo preenchido: exportação em fila

~~~markdown
# Mudança: exportação em fila

## Entrega, versão e referência
Feature "Exportação de relatórios", versão 2.3.0, do Épico "Relatórios mais rápidos".

## Situação atual e mudança desejada
Hoje a exportação roda na hora e leva até 10 minutos com a tela parada. Com a mudança, o pedido entra numa fila e a pessoa recebe um aviso quando o arquivo fica pronto.

## Motivo, alternativas e impacto no prazo
Exportações longas travam a tela. Otimizar a consulta reduz o tempo, mas não resolve arquivos grandes. O prazo da Feature passa de 10/01 para 24/01.

## Público, dependências e riscos
Público: equipe financeira. Depende do serviço de filas. Risco: o arquivo ficar pronto sem aviso; a tela passa a mostrar o status do pedido.

## Critérios de aceite, testes e reversão
O pedido entra na fila em menos de 2 segundos e o aviso chega quando o arquivo fica pronto. Teste de carga com 50 pedidos simultâneos. Reversão: uma configuração volta à exportação imediata.

## Decisão, responsável, data e justificativa
Responsável pela entrega e solicitante alinharam em 15/01. Supervisor aprovou em 16/01: o ganho compensa as duas semanas a mais.

## Versão final, resultado e evidências
Versão 2.4.0, implantada em 24/01. A tela libera em 2 segundos. Links do PR e do teste de carga.
~~~

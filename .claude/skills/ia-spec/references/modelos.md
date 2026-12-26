# Modelos de especificação

Escolha somente as seções necessárias. Substitua os exemplos por dados confirmados e indique pendências.

## PRD do Épico

- Objetivo estratégico, público e problema observado
- Evidências disponíveis e hipóteses a validar
- Indicador, linha de base, meta, fonte, responsável e prazo
- Escopo, exclusões, restrições e Features associadas

## Feature

- Identificador, domínio e Épico associado, se houver
- Incremento de valor, público, regras e limites
- Critérios de aceite, histórias e dependências

## História de usuário

Exemplo fictício · FTR-01 / US-01

Como pessoa que edita artigos, quero localizar rascunhos pelo título para retomar a edição.

- AC-01 — Dado que existem Lua e Sol, quando digito Sol, então a lista exibe somente Sol.
- AC-02 — Dado o filtro ativo, quando limpo a busca, então Lua e Sol reaparecem na ordem inicial.
- AC-03 — Dada a busca por um título ausente, quando a lista é filtrada, então aparece uma mensagem de nenhum resultado e a opção de limpar.

## Especificação técnica e diagrama

- Versão analisada e referências da análise técnica
- Escopo dos componentes, integrações e fluxo de dados
- Atores e relações C4, com legenda para o que é proposto
- Contratos de entrada, saída, erro e compatibilidade
- Requisitos não funcionais com unidade, limite e método de medição
- Links para decisões e critérios atendidos

## ADR

Estado, contexto, alternativas A e B, vantagens e custos, decisão, responsável e consequências. Registre proposta quando a decisão ainda não tiver sido tomada.

## Plano de testes

| Critério | Camada | Pré-requisito | Ação e resultado esperado | Executor |
| --- | --- | --- | --- | --- |
| AC-01 | Interface | Lua e Sol | Buscar Sol e conferir um único item Sol | Teste de interface |
| AC-02 | Interface | Busca ativa | Limpar e conferir a ordem Lua, Sol | Teste de interface |
| AC-03 | Interface | Apenas Lua e Sol | Buscar Mar e conferir mensagem e opção de limpar | Pessoa revisora |

## Refinamento e prontidão

Registre dependências, ordem, trabalho paralelo, riscos e mitigação. Para um spike, descreva hipótese, método, duração acordada e resultado decisivo. Indique PRONTA, REFINAR ou BLOQUEADA, com evidências, perguntas e responsáveis. Não declare testes executados nesta etapa.

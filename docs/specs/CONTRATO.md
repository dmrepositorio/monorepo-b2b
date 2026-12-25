# Contrato de entrega do B2B

O que CI e QA conferem vem da SPEC, e a SPEC vai no mesmo commit que o código. O SHA do commit identifica os três juntos: SPEC, código e testes. Mudou qualquer um, muda o SHA, e a conferência recomeça.

## Da SPEC ao SHA
1. A issue diz o que se quer. A SPEC fica em `docs/specs/<issue>-<assunto>.md`.
2. Cada critério é um título `### CA-NN: ...`, com o comportamento esperado e ao menos uma linha `**Prova:**` com o comando que o demonstra.
3. Um commit da entrega termina com a linha `Spec: docs/specs/<arquivo>.md`. Vale a mais recente. Assim o SHA diz sozinho qual SPEC cumpre.

## Quem confere o quê
| | CI | QA (`dm_qualidade`, no alone) |
|---|---|---|
| Pergunta | O projeto inteiro continua funcionando? | Esta entrega cumpre a SPEC dela? |
| Faz | Contrato válido, regras de código, tipos, todos os testes, build e navegador | Roda a prova de cada critério no SHA exato e confere se ela prova mesmo o que o critério diz |
| Quando | A cada envio | Depois do CI verde |

## Parecer do QA
- **APROVADO:** todas as provas passaram e todos os critérios foram atendidos.
- **REPROVADO:** alguma prova falhou ou algum critério não foi atendido, por um problema grave e realista.
- **BLOQUEADO:** os critérios foram atendidos, mas há um risco grave fora da SPEC. A pessoa responsável decide.
- O que não está na SPEC vira observação, não reprovação. Se importa, entra como critério novo.
- O que está em "Limites aceitos" na SPEC não reprova.

## Alcance do QA
- O QA roda em toda entrega e revisa só os arquivos alterados no PR. Abre outro arquivo apenas para entender como um alterado é usado.
- Para reprovar um critério com a prova passando, ele aponta o arquivo alterado que tem o problema. Fora deles, vira observação.

## O que reprova
- Só o que é grave e pode acontecer no uso normal ou numa falha realista: queda de rede, disco cheio, processo interrompido, erro humano comum.
- Combinação rara, ou que dependa de má-fé de quem já tem acesso, vira observação.
- Exemplos. Reprova: "com o disco cheio a versão anterior não volta". Observação: "se o histórico do GitHub atrasar e alguém reenviar uma versão antiga no mesmo minuto".
- Regra nova só entra depois de um problema real, e sai se não ajudar.

## Revisão seguinte
- Todas as provas rodam de novo, sempre.
- O QA reavalia os critérios reprovados e o que mudou desde a última revisão.
- Critério já aprovado só reabre se a prova falhar, se o texto dele mudar ou se um arquivo alterado desde então o quebrar. O QA diz qual arquivo. Sem isso, o apontamento vira observação.

## Limite
Uma devolução por entrega. Na segunda reprovação o QA não roda de novo até a pessoa responsável decidir.

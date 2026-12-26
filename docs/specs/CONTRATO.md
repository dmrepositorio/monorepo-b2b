# Contrato de entrega

O que CI e QA conferem vem da SPEC, e a SPEC vai no mesmo commit que o código. O SHA do commit identifica os três juntos: SPEC, código e testes. Mudou qualquer um, muda o SHA, e a conferência recomeça.

## Da SPEC ao SHA
1. A issue diz o que se quer. A SPEC fica em `docs/specs/<issue>-<assunto>.md`.
2. Cada critério é um título `### AC-NN: ...`, com o comportamento esperado e ao menos uma linha `**Prova:**` com o comando entre crases. Projetos que já usam `CA-NN` podem continuar.
3. Um commit da entrega termina com a linha `Spec: docs/specs/<arquivo>.md`. Vale a mais recente.
4. Correção pequena e sem risco: um critério basta. Acesso, dados, integração ou infraestrutura: de três a cinco, incluindo o que deve ser negado.

## Quem confere o quê
| | CI | QA (`dm_qualidade`) |
|---|---|---|
| Pergunta | O projeto inteiro continua funcionando? | Esta entrega cumpre a SPEC dela? |
| Faz | Contrato válido e a suíte completa do projeto | Roda a prova de cada critério no SHA exato e confere se ela prova mesmo o que o critério diz |
| Quando | A cada envio | Depois do CI verde |

## Parecer do QA
- **APROVADO:** todas as provas passaram e todos os critérios foram atendidos.
- **REPROVADO:** alguma prova falhou ou algum critério não foi atendido, por um problema grave e realista.
- **BLOQUEADO:** os critérios foram atendidos, mas há um risco grave fora da SPEC. A pessoa responsável decide.
- O que não está na SPEC vira observação. O que está em "Limites aceitos" na SPEC já foi decidido.

## O que reprova
- Só o que é grave e pode acontecer no uso normal ou numa falha realista: queda de rede, disco cheio, processo interrompido, erro humano comum.
- Combinação rara, ou que dependa de má-fé de quem já tem acesso, vira observação.
- O QA revisa só os arquivos alterados e aponta em qual deles está o problema. Fora deles, vira observação.
- Regra nova só entra depois de um problema real, e sai se não ajudar.

## Revisão seguinte
- Todas as provas rodam de novo, sempre.
- Critério já aprovado só reabre se a prova falhar, se o texto dele mudar ou se um arquivo alterado desde então o quebrar.
- Depois do limite de reprovações em `projeto.toml`, o QA não roda de novo até a pessoa responsável decidir.

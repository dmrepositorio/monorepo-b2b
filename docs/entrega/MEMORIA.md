# Memória do projeto

A memória fica no ai-memory, separada por projeto pelo arquivo `.ai-memory.toml`. Sem ele, o mesmo projeto acaba espalhado em vários nomes.

## Onde cada coisa fica
| Tipo | Lugar |
|---|---|
| Regra que vale para todos os projetos | Skill no catálogo `ia-skills` |
| Conhecimento de uma tecnologia, útil em mais de um projeto | Skill própria |
| Decisão deste projeto | `decisions/` no ai-memory |
| Armadilha já encontrada | `gotchas/` |
| Passo a passo que se repete | `procedures/` |
| O que está sendo feito | Issues |
| Senha, token e dado pessoal | Nunca na memória |

## Modelo de página
```markdown
# Assunto

Contexto: problema
Decisão: escolha, motivo e quem decidiu
Evidência: arquivo, teste ou issue verificável
Pendências: o que falta confirmar
Próxima ação: como continuar
Conferido em: AAAA-MM-DD
```

## Regras
1. Antes de começar, busque as decisões do projeto e confira no código o que puder ter mudado.
2. Ao terminar, proponha o que guardar. Grave só com o ok da pessoa responsável.
3. Se a decisão mudou, atualize a página existente. Duas páginas que se contradizem são piores que nenhuma.
4. Página sem conferência há mais de 90 dias conta como vencida: confira e atualize a data, ou apague com autorização.
5. O que serviu em dois projetos é candidato a skill.

## Limite conhecido
A captura automática guarda o que é digitado no chat, inclusive senha colada. O kit detecta segredos conhecidos, mas não impede a gravação. Se achar um, troque a credencial antes de limpar o registro.

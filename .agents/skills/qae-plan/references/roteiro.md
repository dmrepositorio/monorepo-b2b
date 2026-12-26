# Registro de um caso de teste automatizado

## Matriz

| ID | Critério | Risco | Pré-condição | Ação | Resultado esperado | Criticidade | Tipo |
| --- | --- | --- | --- | --- | --- | --- | --- |
| CT01 | | | | | | | |

## Gherkin

    Cenário: [CT01] <comportamento>
      Dado <estado inicial>
      Quando <ação>
      Então <resultado verificável>

## Evidências

- Referência da história ou defeito e versão analisada
- Arquivos e casos existentes consultados
- Nomes, mensagens e traduções confirmados
- Aprovações por etapa, incluindo o Gherkin antes da implementação
- Resultado local e falha esperada observada pelo QA
- Revisão por par e execução da suíte na mesma versão
- Pendências e motivos para itens não aplicáveis

## Autocrítica exclusiva do QA

- Qual suposição da IA precisei questionar?
- Que erro este teste detecta? Qual poderia deixar passar?
- Como confirmei que falhou pelo motivo correto?
- O que outro QA precisa saber para manter o caso?

## Critérios de conclusão

- [ ] O nome segue a convenção do projeto e inclui o ID do caso.
- [ ] O Gherkin de cada cenário foi aprovado antes do código.
- [ ] A lógica de tela está no Page Object ou abstração equivalente.
- [ ] As esperas dependem de condições observáveis, sem pausas fixas.
- [ ] Os seletores são estáveis e seguem a convenção do projeto.
- [ ] Os dados de teste têm preparação e limpeza controladas.
- [ ] As verificações conferem conteúdo ou estado, além da visibilidade.
- [ ] O QA executou localmente e observou a falha esperada no controle negativo.
- [ ] Os textos afetados foram conferidos nos idiomas aplicáveis.
- [ ] O QA preencheu a própria autocrítica.
- [ ] Outro QA revisou o caso.
- [ ] A regressão da versão correta passou no ambiente local ou de testes.

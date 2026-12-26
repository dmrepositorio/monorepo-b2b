# Agent harness, CLI e chamadas de ferramentas

O modelo recebe contexto e pode responder ou propor uma ação. O harness reúne as instruções e os dados da sessão, apresenta as ferramentas disponíveis, aplica os limites configurados, encaminha as chamadas permitidas e devolve os resultados ao modelo. Também decide quando parar ou devolver o controle à pessoa.

Dois aplicativos podem usar o mesmo modelo e entregar resultados diferentes. Se um deles só pode ler o projeto e o outro também pode executar testes, só o segundo consegue confirmar o resultado de uma execução local. O conjunto exato de recursos varia entre produtos.

## CLI

Onde você dá o comando

CLI significa Command Line Interface, ou interface de linha de comando. O terminal é a janela onde você digita. O shell, como o PowerShell, interpreta a linha. Uma CLI é o programa que recebe o comando e seus argumentos.

- **Exemplo:** Em node teste.mjs, o shell chama a CLI do Node.js para executar um arquivo. Em uma CLI de agente, você pode abrir uma sessão e pedir em português que o agente revise o teste. Um editor gráfico também pode usar um harness.

## Loop do agente

Como a tarefa avança

É o ciclo de preparar o contexto, consultar o modelo, avaliar a próxima ação e incorporar o resultado. Uma volta pode produzir uma resposta final, uma pergunta ou várias chamadas de ferramenta. O ciclo pode terminar sem chamar nenhuma ferramenta.

- **Exemplo:** Se um teste falhar, o modelo pode pedir o arquivo relevante e propor uma correção. O harness verifica se a edição está autorizada. Se a mesma falha persistir sem progresso, o agente deve parar e explicar o bloqueio.

## Tool calling

Como o modelo solicita uma ação

Tool calling é o mecanismo de pedir o uso de uma ferramenta. Uma tool call é um pedido estruturado com o nome da operação e seus argumentos. A ferramenta declara os dados aceitos em um esquema. O sistema valida o pedido e a autorização antes de encaminhá-lo para execução.

- **Exemplo:** No pedido somar(37, 58), somar é o nome da ferramenta e os dois números são argumentos. O retorno da ferramenta, também chamado tool result, precisa ser associado ao pedido correto. Uma chamada proposta ainda não é evidência de execução.

## Skills, MCP e memória

O que o harness pode conectar

Uma skill ensina um procedimento. MCP é um protocolo para disponibilizar ferramentas e recursos. A memória conserva informações selecionadas entre tarefas. Um subagente pode receber uma parte do trabalho em outro contexto.

- **Exemplo:** Uma skill pode orientar uma revisão e o harness pode oferecer uma ferramenta de leitura via MCP. Ferramentas internas também funcionam sem MCP. Carregar uma skill não concede autorização para acessar arquivos.

## Quando parar

O ciclo termina com uma resposta suficiente, um cancelamento, um bloqueio ou um limite de tempo, custo ou tentativas. Em um projeto, defina esses limites e exija evidência antes de declarar a tarefa concluída.

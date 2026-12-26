# Desenhar fluxos

Um desenho mostra de relance quem faz cada passo, onde há decisões e o que acontece quando algo dá errado. Desenhe ao refinar uma Feature, propor uma RFC, explicar uma arquitetura ou revisar uma mudança.

- **Excalidraw:** Esboços, conversas e arquitetura. É um quadro branco de código aberto com traço de mão livre. Onde fica: Arquivo .excalidraw anexado ao PR, à RFC ou à demanda.
- **Mermaid:** Fluxos que mudam junto com o código. O diagrama é escrito como texto num arquivo Markdown. Onde fica: No repositório. O GitHub mostra o desenho no próprio arquivo.

Não use "Compartilhar link" nem "Colaboração ao vivo" com fluxos internos: o desenho passa a ficar num servidor de fora da empresa. A instalação do Excalidraw Boards numa VPS do time está planejada, com a conexão dos agentes via MCP. Até lá, use as opções acima.

## FL-01 · Defina os limites do fluxo
- **Etapa:** Identifique o evento inicial, o resultado esperado e quem participa. Escolha um processo por desenho e indique se ele representa a prática atual ou uma proposta.

## FL-02 · Organize o quadro
- **Etapa:** Agrupe os quadros por equipe e processo. Use um nome fácil de localizar, como “P&D · Roadmap · Solicitação de mudanças”. Registre responsável, data de revisão e a página do guia que o desenho explica.

## FL-03 · Desenhe o caminho principal
- **Etapa:** Organize as etapas de cima para baixo ou da esquerda para a direita. Use retângulos para ações, losangos para decisões e setas para a direção. Nomeie as ações com verbos e identifique os responsáveis.

## FL-04 · Mostre as alternativas
- **Etapa:** Rotule cada saída de uma decisão. Indique bloqueios, retornos e exceções. Se faltar uma regra, marque a dúvida para a equipe em vez de inventar um destino.

## FL-05 · Revise com os participantes
- **Etapa:** Percorra um caso comum e uma exceção. Confirme os responsáveis e os resultados. Em reuniões, separe dúvidas e propostas das etapas já acordadas.

## FL-06 · Guarde e mantenha o desenho
- **Etapa:** Guarde o desenho junto do que ele explica: no PR, na RFC ou na demanda, ou como Mermaid no repositório. Dê acesso de edição a quem mantém o fluxo e de leitura a quem só consulta. Evite links públicos e dados sensíveis. Atualize o desenho quando o processo mudar.

## Modelo

- **Nome e responsável:** Equipe · processo · assunto, e quem mantém o desenho.
- **Processo atual ou proposta:** Diga se o desenho mostra o que acontece hoje ou o que se quer.
- **Objetivo e evento inicial:** O que dispara o fluxo e para que ele existe.
- **Etapas e responsáveis:** Uma ação por caixa, com verbo e quem faz.
- **Decisões e condições de saída:** Cada pergunta com as saídas rotuladas.
- **Exceções, bloqueios e retornos:** O que acontece quando algo falha ou trava.
- **Resultado esperado:** Como termina o caminho principal.
- **Dúvidas em aberto:** Regras que faltam, para a equipe decidir.
- **Referência e data da revisão:** A página do guia ou documento que o desenho explica.

## Exemplo em Mermaid

~~~mermaid
flowchart TD
  inicio["Solicitante descreve o pedido"]
  inicio --> d1{"Muda algo já combinado?"}
  d1 -->|Não| d1x["Demanda nova: vai para a fila de Produto"]
  d1 -->|Sim| d2{"Registro completo (SM-01 a SM-03)?"}
  d2 -->|Não| d2x["Responsável pela entrega completa o registro"]
  d2 -->|Sim| d3{"Riscos e reversão avaliados?"}
  d3 -->|Não ou incerto| d3x["Revisor pede testes e plano de retorno"]
  d3 -->|Sim| d4{"Responsável e solicitante alinharam?"}
  d4 -->|Não| d4x["Ajustar prazo, escopo ou testes"]
  d4 -->|Sim| d5{"Supervisor aprovou?"}
  d5 -->|Não| d5x["Registrar a recusa: vale o combinado"]
  d5 -->|Sim| d6{"Resultado validado?"}
  d6 -->|Não| d6x["Pausar e avaliar a reversão"]
  d6 -->|Sim| fim["Registrar a versão e comunicar o resultado"]
~~~

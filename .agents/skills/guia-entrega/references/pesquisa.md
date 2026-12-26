# Pesquisa, Lei do Bem e ativo intangível

A Lei do Bem reduz impostos de empresas que fazem pesquisa e inovação tecnológica, desde que provem o trabalho com registros técnicos. Hoje o incentivo não se aplica ao time, então tudo nesta página é opcional e não bloqueia nenhuma entrega. Mesmo assim, registrar a pesquisa enquanto ela acontece custa pouco e guarda o que a equipe tentou e por quê.

- **Lei do Bem:** A Lei nº 11.196/2005. O capítulo III dá incentivos fiscais a empresas que investem em pesquisa e inovação tecnológica.
- **P&D:** Pesquisa e desenvolvimento: trabalho feito para resolver um problema técnico cuja solução ainda não se conhecia.
- **Incerteza técnica:** O que a equipe não sabia no começo: se a solução era possível, ou como chegar a ela. É o que diferencia pesquisa de trabalho de rotina.
- **Ativo intangível:** Um bem sem forma física, como um software próprio. Em certos casos, a contabilidade registra parte do custo de desenvolvimento como patrimônio da empresa, e não como despesa.

## Meu trabalho conta como pesquisa?

Faça uma pergunta: no começo, alguém na equipe sabia como resolver o problema? Se a resposta só veio depois de testar hipóteses e medir resultados, há incerteza técnica e vale registrar. Se a solução estava na documentação ou já tinha sido feita antes, é trabalho de rotina.

- Rotina: Criar uma tela ou um cadastro com tecnologia que a equipe já domina.
- Rotina: Trocar uma biblioteca por outra equivalente.
- Rotina: Corrigir um bug com causa conhecida.
- Rotina: Ajustar desempenho seguindo a documentação da ferramenta.
- Pode ser pesquisa: Na exportação de relatórios, a fila reduziu o tempo de 10 para 8 minutos, mas a meta era 5. A equipe não sabia se o gargalo era o banco de dados ou a montagem do arquivo e precisou testar as duas hipóteses.
- Pode ser pesquisa: Usar IA para classificar pedidos sem saber se os dados disponíveis bastavam para chegar à precisão exigida.

Na dúvida, registre. Se o incentivo um dia se aplicar, quem decide o que conta é a contabilidade.

## O que registrar no dia a dia

- **No Épico:** A dúvida técnica em uma frase, no campo "Hipótese ou dúvida técnica (opcional)". Exemplo: "Não sabemos se dá para exportar 2 GB em 5 minutos sem trocar o banco de dados."
- **No PR do experimento:** A hipótese testada, como você mediu e o resultado, com números.
- **Nas tentativas que falharam:** O motivo do descarte, no mesmo PR ou num PR fechado. Elas mostram que a solução não era óbvia.
- **No apontamento de horas:** As horas lançadas no Épico ou na Feature da pesquisa, para saber depois quanto tempo ela levou.

## PD-01 · Qual é a abrangência?
- **Quem costuma responder:** Produto
- **Orientação:** A novidade é nova para a empresa, para o mercado ou para o mundo? Diga com o que você comparou para chegar a essa resposta.

## PD-02 · Qual é o objetivo principal?
- **Quem costuma responder:** Produto
- **Orientação:** Identifique o problema técnico ou de negócio, quem é afetado e o resultado esperado.

## PD-03 · O que motivou o desenvolvimento?
- **Quem costuma responder:** Dev
- **Orientação:** Descreva o cenário inicial, suas limitações e por que foi necessário investigar uma solução.

## PD-04 · O que mudou em relação às soluções existentes?
- **Quem costuma responder:** Dev
- **Orientação:** Compare antes e depois. Descreva a tecnologia, as aplicações, os avanços, as alternativas consideradas e por que a solução não era trivial. Diferencie benefícios previstos dos demonstrados.

## PD-05 · Quais são as etapas por período?
- **Quem costuma responder:** Dev e Produto
- **Orientação:** Organize por trimestre e ano as atividades, os experimentos, os testes e as metas até a conclusão. Separe o planejado do realizado.

## PD-06 · Quais barreiras tecnológicas foram enfrentadas?
- **Quem costuma responder:** Dev
- **Orientação:** Dê atenção especial à incerteza técnica. Explique o que era desconhecido, as hipóteses testadas, os limites mensuráveis e o que os testes revelaram, inclusive tentativas sem sucesso.

## PD-07 · Quais parcerias participaram ou estão previstas?
- **Quem costuma responder:** Gestão
- **Orientação:** Identifique instituições de ciência e tecnologia, universidades, laboratórios, institutos e prestadores envolvidos. Informe o papel e o período de cada parceria.

## PD-08 · Quais conhecimentos foram adquiridos ou aprofundados?
- **Quem costuma responder:** Dev
- **Orientação:** Registre estudos, artigos, métodos, linguagens e frameworks que a equipe precisou aprender. Isso ajuda a contabilidade a classificar o trabalho como pesquisa básica, pesquisa aplicada ou desenvolvimento experimental.

## PD-09 · Outras empresas do grupo econômico participaram?
- **Quem costuma responder:** Gestão
- **Orientação:** Se a empresa fizer parte de um grupo econômico (empresas ligadas aos mesmos donos), identifique as que participaram e o que cada uma fez. Se não se aplicar, diga por quê.

## PD-10 · Quais resultados econômicos e de inovação foram obtidos?
- **Quem costuma responder:** Produto e gestão
- **Orientação:** Compare qualidade, produtividade, desempenho e competitividade com a situação inicial. Separe o que foi medido do que é projeção de receita, custo, novos mercados e retorno nos primeiros cinco anos. Informe as fontes e as premissas.

## PD-11 · Quais tecnologias e integrações foram utilizadas?
- **Quem costuma responder:** Dev
- **Orientação:** Liste linguagens, frameworks, bancos de dados, plataformas, metodologias e padrões de projeto. Explique a função de cada componente e quais sistemas foram integrados.

## Exemplo preenchido: exportação de relatórios

Exemplo hipotético, com as perguntas que cabem a quem desenvolve.

- **Épico:** Exportação de relatórios grandes
- **Hipótese ou dúvida técnica:** Não sabemos se dá para exportar 2 GB em 5 minutos sem trocar o banco de dados.
- **PD-03 · O que motivou:** A exportação levava 10 minutos e travava a tela. Depois da fila, caiu para 8 minutos, ainda acima da meta de 5.
- **PD-06 · Barreiras:** Não sabíamos onde estava o gargalo. Hipótese 1, a consulta ao banco: o plano de execução mostrou que ela respondia por 30% do tempo. Hipótese 2, a montagem do arquivo inteiro em memória: gerar o arquivo em partes levou o tempo a 6 minutos. A compressão em paralelo não melhorou (6,2 minutos) e foi descartada. PRs dos três testes vinculados.
- **PD-11 · Tecnologias:** Fila de tarefas, geração do arquivo em partes (streaming) e armazenamento de objetos para o download.
- **Horas:** 42 horas no Épico, de março a abril, conforme o apontamento.

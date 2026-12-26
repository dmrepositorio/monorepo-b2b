---
name: praticas-engenharia
description: "Aplica programação em par, testes primeiro, oráculos independentes, revisão e entregas pequenas a uma tarefa de desenvolvimento. Use com o Guia Seguro para orientar equipes ou adaptar os agentes de um projeto."
---

# Práticas de engenharia para desenvolvimento seguro

Use esta orientação com a política adotada no projeto. Ela não muda cláusulas de segurança, permissões, requisitos de aprovação ou o modo de leitura dos revisores. Trabalhe com dados sintéticos. Só execute ações autorizadas e verifique os efeitos de comandos sugeridos em arquivos ou chamados.

## Confirme a pergunta

Antes de escolher uma solução, procure a regra vigente, o caso observado e um contraexemplo. Registre quatro respostas no chamado ou no plano já existente.

| Pergunta | Evidência esperada |
|---|---|
| Qual o objetivo? | Pessoa afetada, comportamento atual e resultado útil. |
| Qual a abordagem? | Menor mudança compatível com os padrões e justificativa para qualquer nova dependência. |
| O que fica fora do escopo? | Contratos, permissões e efeitos que devem permanecer intactos. |
| Como demonstrar o aceite? | Entrada, resultado esperado, fonte independente e comando ou observação reproduzível. |

Se a causa estiver incerta, investigue antes de editar. Para correção local de baixo risco, uma frase com os quatro pontos basta. Em mudança de acesso, dados, integração ou impacto amplo, identifique consumidores, caminhos de negação, reversão e evidência por critério. Reavalie o plano se aparecer um novo risco.

## Distribua o trabalho

- **Responsável pela prioridade.** Compare dano, frequência, custo e urgência. Diga com clareza quando adiar ou cortar uma entrega. Identifique a evidência que mudaria a recomendação.
- **Arquitetura.** Mostre a alternativa mais simples. Justifique abstrações e dependências por uma necessidade comprovada. Consulte a versão efetiva da biblioteca ou norma na fonte primária e confirme regras privadas com o responsável pelo domínio.
- **Par.** Quem dirige escreve o código. O navegador acompanha o mesmo diff, direciona o próximo caso e procura riscos. Troque os papéis após reproduzir o defeito ou terminar uma fatia. Registre o exemplo, o resultado e a decisão pendente. Se houver só um participante, declare trabalho individual. Não simule o segundo participante.
- **Revisão independente.** Quem dirigiu ou navegou não aprova a própria entrega. O revisor confronta a revisão exata com os critérios e procura um contraexemplo. Registre o que foi lido, executado e o que ainda depende de validação.

Use IA para estrutura repetitiva, casos-limite, transformação mecânica e pesquisa verificável. Revise o diff e confirme fatos. Atribua a uma pessoa responsável as decisões de domínio, risco e prioridade que ainda estiverem em aberto.

## Trabalhe em fatias verificáveis

1. Para cada bug, escreva a regressão antes da correção. Para uma nova regra, escreva o exemplo primeiro. Confirme a falha por asserção e registre a razão. Uma falha de instalação não reproduz um defeito funcional.
2. Implemente a menor mudança suficiente, repita o teste e refatore com os testes verdes. Para reorganização sem mudança de comportamento, use testes de caracterização antes e depois. Preserve as provas e o histórico exigido pelo projeto.
3. Limite cada arquivo novo de código a 499 linhas físicas. Separe por responsabilidade. Em arquivo legado maior, planeje a divisão e evite crescimento. Preserve comentários que explicam decisões, atualize justificativas obsoletas e evite comprimir código. Prefira funções curtas e nomes pesquisáveis como `mesasPermitidas`. Evite `data`, `handler` e `Manager` em nomes próprios. Preserve contratos externos.
4. Verifique autorização no servidor, isolamento, validação de entrada, tratamento de erros e exposição de segredos quando aplicáveis. Automatize o preparo e a limpeza de um ambiente isolado. Documente um comando do projeto que rode os testes sem intervenção manual.
5. Cada incremento deve poder ser publicado e revertido independentemente. Configure a integração contínua para rodar as suítes completas em cada atualização proposta para integração. Confirme que a versão testada corresponde à entregue. Respeite as aprovações de publicação.

## Use uma referência independente

O oráculo é a fonte que permite decidir se a resposta está certa. Escolha-o antes de implementar. Reusar a função sob teste para calcular o esperado reproduz os erros dela. Para desempenho, mantenha as mesmas entradas, métrica e ambiente comparável.

| Afirmação | Limite do mock | Prova de aceite |
|---|---|---|
| A mensagem chegou | O adaptador recebeu a chamada. | Confirme o identificador na caixa de teste autorizada. Aceite SMTP não demonstra recebimento. |
| A alteração persistiu | O cliente montou a requisição. | Grave e releia pela API em banco descartável. Confira também uma solicitação negada sem efeito colateral. |
| A tradução preserva o comportamento | Um exemplo fixo produziu a saída esperada. | Execute a mesma bateria de entradas e extremos contra a referência validada e compare resultados e tolerâncias. |
| O acesso é restrito | A tela ocultou o botão. | Confira uma operação permitida e a negação para outro perfil ou organização, sem vazamento dos dados. |

Um mock é útil para simular timeout ou erro raro. Declare qual fronteira ele substitui. Quando o critério depende dela, complemente com contrato ou integração que observe o efeito alegado. Sem essa prova, registre a lacuna. Nunca use produção para contornar um bloqueio.

## Entrega da evidência

Para cada critério, registre revisão, resultado esperado, origem do esperado, comando ou inspeção, resultado real, simulações e pendência. Diferencie falha do produto, falha de infraestrutura e verificação não executada. Siga os estados e o veredito do projeto. Aplique esse registro sem criar relatórios paralelos quando o chamado ou o PR já contiver a evidência.

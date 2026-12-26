# Lançamento gradual

Como colocar uma Feature em produção aos poucos, com feature flags: primeiro para poucas pessoas, depois para todas, podendo voltar atrás sem um novo deploy. Os papéis, a comunicação e o checklist são sugestões. Adapte ao seu time.

A liberação gradual acontece entre a implantação e a confirmação de acesso da Feature. Com a flag, o código chega à produção desligado (FT-03) e só conta como entregue quando o público previsto usa e Produto confirma o aceite (FT-04).

## O que é uma feature flag

Uma feature flag é um if no código cujo valor vem de uma configuração, e não do próprio código. Você publica o caminho novo desligado e decide depois, sem deploy, quem passa a usá-lo.

~~~ts
// O id vem da sessão autenticada (SEC-002), nunca do navegador.
const usuario = sessao.usuario;

if (flags.ativa('exportacao_em_fila', usuario.id)) {
  return exportarEmFila(pedido);   // caminho novo
}
return exportarAgora(pedido);      // caminho antigo, sem mudança
~~~

- Cada flag deixa dois caminhos no código. Teste os dois e o desligamento.
- Mantenha o banco compatível com os dois caminhos enquanto a flag existir. A flag não desfaz o que já foi gravado.
- Dê à flag um nome que diga o que ela liga, como exportacao_em_fila, e anote quem é o responsável.
- Remova a flag de liberação e o caminho antigo depois dos 100%. Flag esquecida vira código morto.
- Não coloque segredos nem dados pessoais na configuração da flag.

## Antes de ativar

- **LI-01:** Definir a meta, os sinais a observar e o limite que faz recuar.
- **LI-02:** Combinar quem decide avançar ou recuar e quem responde às dúvidas.
- **LI-03:** Publicar a versão com a flag desligada e testar os dois caminhos.
- **LI-04:** Testar o desligamento da flag e registrar piloto, etapas e responsável.

## Durante a liberação

- **LI-05:** Ativar o piloto e confirmar que quem está fora continua no caminho antigo.
- **LI-06:** Avisar as pessoas que passam a ver a novidade, com um exemplo de uso.
- **LI-07:** Em cada etapa, comparar os sinais com o limite antes de ampliar.

## Depois dos 100%

- **LI-08:** Produto confirmar o aceite com o público previsto (FT-04).
- **LI-09:** Comparar o resultado com a meta e retirar a flag e o caminho antigo.

## Simule uma liberação

Escolha uma etapa para ver o que muda. O exemplo é a exportação em fila, e a simulação não altera nenhum servidor.

- **Desligada:** Todos usam a exportação anterior. Teste os dois caminhos e o retorno ao anterior. Mantenha o banco compatível com ambos.
- **Piloto:** Ative exportacao_em_fila só para dois IDs internos autorizados. Confira um caso real com o grupo e verifique que alguém de fora continua no fluxo anterior.
- **10%:** Inclua o piloto e amplie para uma faixa estável de usuários elegíveis. Compare erros, tempo de conclusão e resultados com a versão anterior.
- **50%:** Amplie se o volume observado for suficiente e os limites combinados forem respeitados. Em grupos pequenos, prefira uma lista nominal por etapa.
- **100%:** Libere para todo o público elegível e valide FT-04. Após estabilização, retire a flag, o caminho antigo e a lista piloto. Registre a versão e o resultado.

### Para quem implementa

- No servidor, valide a sessão e as permissões (SEC-002) antes de avaliar a flag. Use o ID interno autenticado. Ignore IDs enviados pelo navegador para selecionar o grupo. Se a configuração falhar, mantenha o fluxo anterior.
- Use uma faixa estável por usuário, por exemplo hash determinístico da chave da flag e do ID, módulo 100. Inclua o piloto explicitamente nas etapas parciais. Uma faixa de 10% não garante exatamente 10% das pessoas.
- Antes de avançar, combine responsável, amostra, janela e limite. Exemplo ilustrativo para ampliação após o piloto: observar 100 exportações em pelo menos 24 horas sem divergências e com erro no máximo 1 ponto percentual acima da referência. Se faltar amostra, aguarde ou revise o plano.
- Se houver acesso indevido, arquivos divergentes ou degradação além do limite, pause a expansão, desligue a flag, verifique filas e dados já gravados e registre a decisão. A flag não desfaz gravações. Aplique SC-008 em caso de incidente.
- Registre quem alterou a configuração, quando, qual versão e qual grupo. Evite expor identificadores nos relatórios. A implantação (FT-03) e o acesso pelo público combinado (FT-04) têm verificações distintas.

## Modelo de aviso

~~~text
Pessoal, a partir de [data], [grupo] vai usar [nova funcionalidade].

O que muda: [mudança em uma frase].
Para começar, acesse [link] e [primeiro passo].
Se algo der errado, fale com [pessoa ou canal]. Podemos voltar ao jeito anterior a qualquer momento.

Até [data], contem se ficou mais fácil e onde tiveram dificuldade.
~~~

# SPEC: esteira de entrega

O código é feito e testado no alone. A VPS é a produção e só recebe o que passou pelo CI, pelo QA e pela autorização da pessoa responsável.

### CA-01: sem CI verde e QA aprovado no SHA exato, nada avança
A fila não faz o merge e a VPS não aceita a versão, nem um `main` diferente do que o CI testou no PR. Vale a execução do CI que começou por último, mesmo que seja a repetição de uma antiga, e o último parecer do QA.

**Prova:** `python3 -B -m unittest discover -s scripts/cd -p "test_*.py" -k ci_ -k parecer -k aprovacao -k libera_com -k atras_do_main -k reprovacao_durante -k conferencia_da_vps`

### CA-02: sem a etiqueta `fila` da pessoa responsável naquela versão, nada avança
A etiqueta precisa ser anterior ao merge. Código que entra depois dela não herda a autorização, e PR que teve envio forçado é recusado. Merge pelo botão do GitHub não é publicado, porque não leva a marca que a fila deixa.

**Prova:** `python3 -B -m unittest discover -s scripts/cd -p "test_*.py" -k etiqueta -k juncao -k versao_antiga -k so_o_dono`

### CA-03: a VPS só aceita as imagens esperadas, completas, pelos dois comandos permitidos
A chave de publicação não abre terminal. O programa confere essa restrição a cada chamada.

**Prova:** `python3 -B -m unittest discover -s scripts/cd -p "test_*.py" -k comandos_exatos -k imagens_esperadas -k pacote_incompleto -k chave_`

### CA-04: o ensaio não muda a produção
No modo ensaio, a versão é testada numa rede isolada, com uma cópia do banco, e para aí. No modo real, só publica depois desse ensaio e de conferir tudo de novo, inclusive o modo.

**Prova:** `python3 -B -m unittest discover -s scripts/cd -p "test_*.py" -k ensaio`

### CA-05: se a troca falhar, a versão anterior volta sozinha
Vale também com o disco cheio, inclusive depois de os contêineres novos entrarem: há uma reserva de espaço, criada antes da troca, que só a volta libera. Um passo que falha é repetido e não impede os outros. Se algo não voltar, o aviso diz o quê.

**Prova:** `python3 -B -m unittest discover -s scripts/cd -p "test_*.py" -k troca -k volta -k disco_cheio`

### CA-06: senha e dado de cliente não saem da VPS
A saída que vai para o GitHub traz só o resumo. O detalhe fica no registro da VPS.

**Prova:** `python3 -B -m unittest discover -s scripts/cd -p "test_*.py" -k segredo`

### CA-07: o contrato sai do próprio SHA
O CI recusa entrega sem SPEC, ou com critério sem prova.

**Prova:** `python3 -B -m unittest discover -s scripts/qa -p "test_*.py"`

### CA-08: o alone gera e entrega só o que mudou, e avisa o resultado no PR
As imagens saem do commit exato, sem a chave da API na lista de processos. Uma queda entre o merge e a entrega não a perde.

**Prova:** `python3 -B -m unittest discover -s scripts/cd -p "test_*.py" -k entrega`

## Limites aceitos
- A VPS confia no conteúdo que o alone envia: quem controla o alone controla o que é gerado. Etiqueta, CI e QA continuam conferidos no GitHub.
- A marca da fila é texto: a pessoa responsável conseguiria digitá-la num merge manual. Etiqueta, CI e QA continuam exigidos.
- Quem já tem acesso à VPS pode tirar a restrição da chave de publicação. Sem a restrição inteira, o programa nem é chamado e não tem como avisar.
- Etiqueta, parecer ou CI que mudem no instante exato do merge ou da troca, depois da última conferência.
- O dono do repositório controla a conta do GitHub: apagar ou reescrever os próprios comentários é decisão dele.
- O plano gratuito não bloqueia o `main`. Um merge direto é possível, mas não é publicado.
- Voltar a versão não desfaz migração. Por isso as migrações são aditivas.
- Com o alone desligado, CI, QA e fila esperam.
- Se o ensaio reprovar, o código fica no `main` sem ir ao ar, até a correção.

# Fluxo de engenharia

Uma issue de Atividade carrega o contexto. Cole o bloco abaixo no corpo da issue e adapte os valores. Use o número real da Feature de origem. Em `dependencias`, liste apenas pendências abertas.

```dm-fluxo
{
  "nivel": "atividade", "feature": 12, "tipo": "bug",
  "objetivo": "Rejeitar dia 32", "abordagem": "Reusar a regra do calendário",
  "limites": "Preservar o dia 31", "responsavel": "ana",
  "impacto": "local", "riscos": [], "dependencias": [],
  "causa": "A condição inclui o dia 32",
  "criterios": {"AC-01": "Recusar 32 e aceitar 31"}
}
```

Para o PR da atividade, coloque o bloco seguinte na descrição. Depois de abrir o PR, acrescente o campo opcional `"pr": 9` à ficha da atividade com o número real. Assim as próximas edições da issue retomam o PR vinculado. Substitua o número da issue, os logins e o SHA pelo valor de `git rev-parse HEAD`. Substitua as evidências fictícias por resultados observados. Cada commit exige atualizar o SHA e repetir as provas. Informe todos os integrantes do par.

```dm-evidencias
{
  "issue": 7, "sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "participantes": ["ana", "bia"],
  "red": "Teste do limite falhou porque 32 foi aceito",
  "green": "O mesmo teste recusou 32 e aceitou 31",
  "provas": {
    "AC-01": {
      "oraculo": "Calendário definido no contrato v2",
      "observado": "HTTP 422 para 32 e HTTP 200 para 31",
      "fonte": "Execução 17, teste de limite", "resultado": "passou", "metodo": "integracao"
    }
  }
}
```

## Roteamento

- `consulta`, `reteste`, causa de bug desconhecida ou impacto `incerto` levam a diagnóstico. Não inicie implementação nessa etapa.
- `bug` comprovado e `documentacao` com impacto `local` e sem riscos usam o caminho curto. Registre a abordagem na issue.
- `funcionalidade`, `refatoracao`, impacto `amplo` ou risco exigem `plano`, `reversao` e `aprovacao` na issue. Registre a decisão de quem aprovou. O fluxo confere a presença. O revisor confere a autoria.
- Riscos aceitos são `acesso`, `dados`, `contrato`, `integracao`, `concorrencia`, `infra` e `interface`. Acesso exige provas `permitido` e `negado` no bloco do PR. Interface exige `teclado` e `toque`. Bloqueios e dependências abertas seguem para o líder. Descreva motivo, início, responsável e próxima ação em `bloqueio`.
- Bug ou funcionalidade exige `red` e `green` nas evidências. Refatoração exige `antes` e `depois`. Cada critério AC-NN exige uma prova. Métodos aceitos incluem `unitario`, `integracao`, `contrato`, `e2e`, `inspecao` e `mock`. Para acesso, dados, concorrência e integração, use evidência de integração ou E2E. Isole os critérios de natureza diferente em atividades próprias.

## Verificação no GitHub

O resumo da execução mostra o próximo papel e as pendências. O fluxo não executa instruções dos textos. Para obter o contexto local com GitHub CLI autenticado, use `python3 .github/fluxo/executar.py --repo DONO/REPO --issue 7` ou `--pr 9`. O contexto contém dados da issue. Evite anexar o JSON bruto em canais públicos.

O evento de PR verifica se a entrega pode seguir para revisão. A revisão submetida e a execução manual com o número do PR conferem a integração. Exigem aprovação nativa independente no SHA atual, ausência de pedido de alteração, PR fora de rascunho e checks de GitHub Actions de `checks.json` concluídos com sucesso. Os nomes precisam ser únicos. O limite de 100 checks por versão causa bloqueio se ultrapassado.

Após todos os checks, reexecute pelo menu Actions ou rode `python3 .github/fluxo/executar.py --repo DONO/REPO --pr 9 --fase integracao`. A edição da issue com PR vinculado atualiza o encaminhamento. Reavalie o gate do PR antes da integração. Configure no GitHub proteção da branch com revisão obrigatória, descarte de aprovações antigas e os checks do projeto. A checagem do fluxo não substitui essas proteções. Não inclua o próprio fluxo na lista. A automação não publica, aprova ou faz merge.

## Após a integração

- O merge encaminha a atividade para validação. Inclua `"validacao": {"versao":"SHA_INTEGRADO","revisor":"caio","resultado":"passou","fonte":"Execução 44 em Developer"}` na ficha da issue. Execute novamente a conferência pelo número do PR integrado. Se falhar, registre o motivo e retome a mesma atividade.
- Para `nivel` igual a `feature`, registre na issue `publico`, `atividades`, `homologacao`, `versao`, `acesso`, `aceite` e `monitoramento` com referências verificáveis. Implantar sem confirmar o acesso deixa a entrega pendente.
- Para `nivel` igual a `epico`, registre `publico`, `indicador`, `inicial`, `meta`, `fonte`, `data`, `features`, `medicao` e `resultado` como texto. Para `parcial`, `nao_atingido` ou `inconclusivo`, registre `decisao` e `motivo`. Apenas `atingido` indica cumprimento da meta.

A equipe confirma a veracidade de evidências, dependências, perfis e resultados de negócio. A ferramenta não consulta produção nem valida o conteúdo de links.

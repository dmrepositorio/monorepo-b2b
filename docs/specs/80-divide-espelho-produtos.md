# SPEC: dividir o motor do espelho de produtos

Issue #80. O arquivo `espelho-produtos.service.ts` estava em 587 linhas de código, acima do limite de 500 do projeto (congelado no teto do CI). A etapa 6 (#59) adiciona a carga por código, grupo e marca nesse motor, o que o faria crescer e reprovar no CI. Esta entrega divide o motor **sem mudar comportamento**, para a #59 nascer dentro do limite.

A divisão segue "serviço por operação": a classe `EspelhoProdutosService` continua existindo, com os mesmos métodos públicos (`ver`, `iniciar`, `sincronizar`, `sincronizarEstoque`, `aplicarGruposLiberados`, `pronto`). O motor da carga de produtos sai para `CargaProdutosService` (`carga-produtos.service.ts`); as funções puras, tipos e constantes vão para `linha-espelho.ts`; a leitura e gravação das chaves na tabela `settings` vão para `espelho-produtos.settings.ts`. O arquivo antigo reexporta pelo caminho antigo o que foi movido, para nenhum import de fora quebrar.

Os testes de unidade que exercitavam membros internos do motor (`alteracoes`, `entra`, `permitidos`) passam a instanciar `CargaProdutosService`, com as mesmas asserções: o teste acompanha a unidade que mudou de lugar, sem enfraquecer.

### CA-01: os testes do módulo seguem verdes, com o comportamento intacto
A suíte do módulo `catalogo-erp` (44 testes) cobre a carga completa, as alterações desde o marco, o filtro de grupos liberados e o espelho de estoque. Passava antes da divisão e passa depois, sem teste enfraquecido, pulado ou apagado.

**Prova:** `cd apps/api && ../../node_modules/.bin/jest catalogo-erp --maxWorkers=2`

### CA-02: cada arquivo do módulo fica dentro do limite e o teto do CI não sobe
Depois da divisão, nenhum arquivo novo passa de 500 linhas de código e o `espelho-produtos.service.ts` fica abaixo do teto anterior (587). O verificador de regras do projeto não acusa arquivo acima do teto.

**Prova:** `node scripts/ci/regras.mjs`

### CA-03: a superfície pública não muda
A classe `EspelhoProdutosService` mantém os métodos usados de fora (`ver`, `iniciar`, `aplicarGruposLiberados`) e o arquivo segue exportando `dataHoraErp`, `linhaEspelho`, `somarEstoque` e `semMilissegundos` pelo caminho antigo. Os tipos de toda a API compilam.

**Prova:** `cd apps/api && ../../node_modules/.bin/tsc --noEmit -p tsconfig.json`

### CA-04: nada fora do módulo catalogo-erp muda, exceto o teto que esta entrega baixa
Loja, painel, CI e o resto da API ficam iguais aos do ramo principal. A única mudança fora do módulo é `scripts/ci/regras-teto.json`, que deixa de reservar 587 linhas para o arquivo dividido.

**Prova:** `git diff --quiet origin/main...HEAD -- apps/web apps/front scripts .github apps/api/src apps/api/prisma ':!apps/api/src/modules/catalogo-erp' ':!scripts/ci/regras-teto.json'`

## Fora desta entrega
Qualquer mudança de comportamento. A carga escopada por código, grupo e marca (é a #59). Dividir `catalogo-erp.service.ts` (661 linhas), que fica para quando precisar crescer.

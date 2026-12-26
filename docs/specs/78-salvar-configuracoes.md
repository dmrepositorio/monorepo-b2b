# SPEC: salvar nas configurações envia o que está na tela

Issue #78. Nos cartões da página de configurações, a função que salva lia o formulário pela closure. O TanStack Query só troca essa função num efeito, depois da renderização. Um clique entre o preenchimento do formulário e esse efeito enviava os valores iniciais, vazios ou padrão. Apareceu como falha intermitente no CI (PR #77) e pode apagar a configuração de quem clicar rápido.

A correção passa os valores no próprio clique (`salvar.mutate(form)`). A função de salvar não lê mais o estado do componente.

### CA-01: cada cartão salva os valores carregados, mesmo com a função da primeira renderização
O teste prende a mutação às opções da primeira renderização, o que abre a janela da falha sempre. Cobre empresa padrão do ERP, API Gateway, armazenamento S3, bloqueio de e-mail, servidor SMTP, atualização do app, agente de orçamento e textos da vitrine. Com o código anterior, os 5 casos falham.

**Prova:** `cd apps/web && ../../node_modules/.bin/vitest run src/pages/settings/SettingsPage.salvar.spec.tsx --maxWorkers=2`

### CA-02: o comportamento que já existia continua igual
Segredos em branco não são enviados, o ERP vazio envia `null` e os demais casos da página seguem passando.

**Prova:** `cd apps/web && ../../node_modules/.bin/vitest run src/pages/settings/SettingsPage.spec.tsx --maxWorkers=2`

### CA-03: nenhuma mutação da página lê o formulário pela closure
Uma mutação nova no mesmo formato reabriria a falha.

**Prova:** `! grep -nE 'mutationFn: \(\) =>' apps/web/src/pages/settings/SettingsPage.tsx`

### CA-04: nada fora do painel muda
API, loja, scripts e CI ficam iguais aos do ramo principal.

**Prova:** `git diff --quiet origin/main...HEAD -- apps/api apps/front scripts .github Dockerfile Dockerfile.web Dockerfile.front package.json pnpm-lock.yaml`

## Fora desta entrega
Reestruturar os cartões para criar o formulário já com os dados, sem o `useEffect`. Corrigir mutações fora da página de configurações.

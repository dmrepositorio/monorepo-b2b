# SPEC: migração para a fila de merge e o CI/CD nativos do GitHub

O repositório passou para a organização `dmrepositorio`, pública. Isso destrava os recursos nativos que o Aponta já usa e que o repo pessoal privado não tinha: a fila de merge do GitHub (`merge_group`), runners hospedados e o deploy por GitHub Actions com Environment. Esta entrega troca a fila e a esteira caseiras por esse modelo, preservando o que vale (revisão independente, contrato CA, e o ok humano por versão antes de publicar).

O CI passa a rodar em runner hospedado e também na fila de merge, com um gate de varredura de segredos (gitleaks) sobre uma allowlist versionada dos falsos positivos já auditados. O deploy dispara depois do CI no `main` e **reaproveita a interface `conferir`/`publicar` da VPS sem mudar o lado de lá**: constrói as imagens no runner e as entrega como hoje. O ok humano por versão passa a ser o Required reviewers do Environment `production`. As regras e a esteira deixam de apontar para `alfredo-maia` e passam a `dmrepositorio`.

A troca da fila e do runner antigos (desligar o `b2b-fila.service` e o runner local) é operação na máquina, fora do repositório, e acontece depois que este fluxo estiver verde.

### CA-01: o CI roda em runner hospedado e na fila de merge
O `ci.yml` usa runner hospedado do GitHub e é disparado também pela fila de merge, para testar o resultado combinado que entra no `main`.

**Prova:** `grep -qE 'runs-on: ubuntu-latest' .github/workflows/ci.yml`
**Prova:** `grep -qE '^  merge_group:' .github/workflows/ci.yml`

### CA-02: o CI tem gate de varredura de segredos com allowlist versionada
Há um `.gitleaks.toml` com a allowlist dos falsos positivos auditados, e o CI roda o gitleaks em modo histórico sobre ele.

**Prova:** `test -f .gitleaks.toml`
**Prova:** `grep -qF 'gitleaks git . --config .gitleaks.toml' .github/workflows/ci.yml`

### CA-03: o deploy dispara após o CI no main e reaproveita conferir/publicar da VPS
O `deploy.yml` é acionado pela conclusão do CI (`workflow_run`) e usa as mesmas chamadas `conferir <sha>` e `publicar <sha>` da esteira atual, sem alterar o lado da VPS.

**Prova:** `grep -qE 'workflow_run:' .github/workflows/deploy.yml`
**Prova:** `grep -qF 'conferir $SHA' .github/workflows/deploy.yml`
**Prova:** `grep -qF 'publicar $SHA' .github/workflows/deploy.yml`

### CA-04: o deploy em produção exige o ok humano
O job de produção usa o Environment `production`, onde o Required reviewers guarda o ok humano por versão antes da entrega.

**Prova:** `grep -qE 'environment: production' .github/workflows/deploy.yml`

### CA-05: regras e esteira apontam para dmrepositorio
A regra de escopo do `AGENTS.md` e o `REPOSITORIO` da esteira passam a `dmrepositorio`, mantendo a `Social-Distribuidora` proibida.

**Prova:** `grep -qF 'dmrepositorio/*' AGENTS.md`
**Prova:** `grep -qF "REPOSITORIO = 'dmrepositorio/monorepo-b2b'" scripts/cd/autorizacao.py`

### CA-06: o review independente está definido para o fluxo nativo
O QA passa a ser o agente `dm_qualidade` (que não implementou), revisando o SHA exato, rodando `contrato.py provar` e postando o parecer; o merge só sai depois do parecer aprovado. Substitui o `ambiente/b2b qa` aposentado.

**Prova:** `grep -qF 'dm_qualidade' AGENTS.md`
**Prova:** `grep -qF 'contrato.py provar' AGENTS.md`

### CA-07: o deploy roda num runner self-hosted no alone
A VPS só aceita SSH do IP do alone (firewall). Por isso o job de deploy sai de um runner self-hosted no alone (etiqueta `b2b-cd`), enquanto o CI segue em runner hospedado. O SSH fixa `-F none` (ignora o `~/.ssh/config` do usuário) e `IdentitiesOnly=yes` (ignora o agente) para usar só a chave restrita de publicação — o usuário do alone tem chave própria também aceita na VPS, sem comando forçado.

**Prova:** `grep -qF '[self-hosted, b2b-cd]' .github/workflows/deploy.yml`
**Prova:** `grep -qF 'runs-on: ubuntu-latest' .github/workflows/ci.yml`
**Prova:** `grep -qF 'ssh -F none -i' .github/workflows/deploy.yml`

### CA-08: o conferir da VPS usa o critério nativo, não a fila caseira
O `conferir_commit` libera um commit do main quando ele veio de um PR mesclado com CI verde e `QA: APROVADO` do mantenedor (`QA_AUTOR`), sem exigir a marca nem a etiqueta da fila caseira. O ruleset do GitHub garante que só se mescla no main pela fila nativa com os checks obrigatórios verdes.

**Prova:** `grep -qF "QA_AUTOR = 'alfredo-maia'" scripts/cd/autorizacao.py`
**Prova:** `cd scripts/cd && python3 -m unittest -q test_autorizacao`

### CA-09: arquivo só de CI não reconstrói imagem de aplicação
O `.gitleaks.toml` configura o scanner de segredos no CI e não entra em nenhuma imagem. Entra em `SEM_IMAGEM`, então mudá-lo sozinho não manda reconstruir contêiner; misturado a uma mudança de aplicação, só a imagem dessa aplicação é refeita.

**Prova:** `python3 -I -c "import sys; sys.path.insert(0,'scripts/cd'); from autorizacao import imagens_afetadas as f; assert f(['.gitleaks.toml'])==() and f(['.gitleaks.toml','apps/api/src/a.ts'])==('api',)"`

### CA-10: o binário do gitleaks é verificado por sha256 antes de rodar
O CI baixa o gitleaks e confere o `sha256` do pacote antes de extrair e executar, para que um pacote trocado sob a mesma tag não rode.

**Prova:** `grep -qF 'sha256sum -c' .github/workflows/ci.yml`
**Prova:** `grep -qF '551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb' .github/workflows/ci.yml`

### CA-11: o contexto de build exclui dependências e caches sem remover o que os Dockerfiles copiam
O `.dockerignore` tira do contexto o `node_modules` (refeito no stage `deps`; no host é glibc, o container é Alpine/musl) e as saídas de build, mantendo `apps/`, `packages/`, `docker/` e os manifestos que os Dockerfiles copiam. Trocar o `.dockerignore` reconstrói as três imagens (não é `SEM_IMAGEM`), de propósito — por isso mesclar esta entrega dispara uma publicação real (imagens equivalentes às atuais).

**Prova:** `grep -qxF '**/node_modules' .dockerignore`
**Prova:** `! grep -qxE '(apps|packages|docker|pnpm-workspace\.yaml|pnpm-lock\.yaml|package\.json|nx\.json)' .dockerignore`

## Fora desta entrega
A limpeza operacional já foi feita: serviço `b2b-fila` desligado, diretório `ambiente/fila` removido, fila de merge caseira `scripts/cd/fila.py` e o publicador manual `scripts/cd/entregar.py` apagados (com seus testes), e o runner antigo do CI (`alone-ci`) aposentado — o runner de deploy (`alone-cd`) permanece. Em `scripts/cd` sobra só o código vivo do deploy nativo: `autorizacao.py` (gate) e `receber_versao.py` (comando forçado na VPS), com seus testes. Fica fora desta entrega apenas mudança nas aplicações.

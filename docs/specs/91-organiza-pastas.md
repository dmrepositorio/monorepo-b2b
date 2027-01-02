# Organização das pastas soltas de scripts/ e docs/

Arrumação sem mudança de comportamento: os arquivos soltos na raiz de `scripts/` e `docs/` foram agrupados em subpastas por assunto, com as referências ajustadas. Não toca em `apps/`, configs de raiz, Dockerfiles nem nas pastas do kit (`.claude/`, `.agents/`, `.codex/`, protegidas pelo manifesto do contrato 74).

`scripts/` passa a ter, além de `ci/`, `cd/`, `qa/`: `infra/` (Traefik, proxy reverso, túnel Sankhya no Mac) e `ferramentas/` (`criar-admin.js`, `fit-custo-b2b-once.mjs`). `docs/` passa a ter, além de `ci/`, `entrega/`, `specs/`: `referencia/` (Swagger do Sankhya, parâmetros do pedido, e-mail, gerador de PDF).

O `dokploy-b2b-sync-deploy.sh` (proibido de rodar, mantido como marcador) segue na raiz de `scripts/`, com as referências internas aos ymls atualizadas para `infra/`. Nenhum arquivo movido entra em imagem (o `.dockerignore` exclui `scripts/` e `docs/`), então as imagens reconstruídas saem equivalentes.

### CA-01: scripts de infraestrutura reunidos em `scripts/infra/`
**Prova:** `test -f scripts/infra/b2b-hel1-traefik-install.sh && test -f scripts/infra/b2b-reverse-proxy-install.sh && test -f scripts/infra/b2b-sankhya-mac-tunnel.sh && test -f scripts/infra/b2b-vps-apply-mac-tunnel.sh`
**Prova:** `! test -e scripts/b2b-hel1-traefik-install.sh`

### CA-02: utilitários reunidos em `scripts/ferramentas/`
**Prova:** `test -f scripts/ferramentas/criar-admin.js && test -f scripts/ferramentas/fit-custo-b2b-once.mjs`
**Prova:** `! test -e scripts/criar-admin.js`

### CA-03: documentos de referência reunidos em `docs/referencia/`
**Prova:** `test -f docs/referencia/sankhya-swagger.json && test -f docs/referencia/parametros-pedido.md && test -f docs/referencia/parametros-pedido.pdf && test -f docs/referencia/gerar_pdf.py && test -f docs/referencia/email.md`
**Prova:** `! test -e docs/sankhya-swagger.json`

### CA-04: allowlist do gitleaks cobre o Swagger pelo nome do arquivo (robusto ao histórico e ao novo caminho)
O `gitleaks git` varre todo o histórico, onde o arquivo já esteve em `docs/sankhya-swagger.json`. Casar pelo nome (não pelo caminho) cobre o blob antigo e o novo sem reacusar o appkey de exemplo.

**Prova:** `grep -qF 'sankhya-swagger\.json$' .gitleaks.toml`
**Prova:** `! grep -qF 'docs/sankhya-swagger\.json$' .gitleaks.toml`

### CA-05: referências funcionais dos install scripts apontam para `scripts/infra/`
**Prova:** `grep -qF 'scripts/infra/b2b-reverse-proxy-wms-homolog.yml' scripts/infra/b2b-reverse-proxy-install.sh`
**Prova:** `grep -qF 'scripts/infra/b2b-hel1-traefik-dynamic.yml' scripts/infra/b2b-hel1-traefik-install.sh`

### CA-06: os consumidores do `criar-admin.js` apontam para `scripts/ferramentas/`
O arquivo é chamado pelo passo "navegador" do CI (`scripts/ci/navegador.sh`, via `.github/workflows/ci.yml`) e pelo script npm `admin:criar`. Ambos seguem o novo caminho; nenhum arquivo versionado referencia o antigo.

**Prova:** `grep -qF 'scripts/ferramentas/criar-admin.js' scripts/ci/navegador.sh`
**Prova:** `grep -qF 'scripts/ferramentas/criar-admin.js' package.json`
**Prova:** `! git grep -qF 'scripts/criar-admin.js' -- ':!docs/specs'`

## Fora desta entrega
Reorganizar as pastas do kit (`.claude/`, `.agents/`, `.codex/`) — exige regenerar o `esteira/instalado.json` pelo instalador do kit, senão o contrato 74 quebra. Mover `apps/`, configs de raiz ou Dockerfiles. Qualquer mudança nas aplicações.

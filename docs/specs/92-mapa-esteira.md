# Mapa único da esteira de desenvolvimento

Documento de gestão, sem mudança de comportamento: reúne num só lugar onde moram as quatro peças da esteira (agentes, hooks, MCPs e o workflow), em Claude e Codex, e como reproduzi-las numa máquina nova. Não toca em código, agente, skill nem no manifesto do kit — só adiciona o mapa em `docs/entrega/ESTEIRA.md` e um ponteiro no `README.md`.

O mapa separa o que é versionado do que é segredo de máquina: os modelos de config entram com marcadores (`<...>`), nunca com URL privada ou caminho real. Nada movido ou gerado entra em imagem (o `.dockerignore` exclui `docs/`), então a mudança é no-op para o deploy.

### CA-01: o mapa existe e cobre as quatro peças
**Prova:** `test -f docs/entrega/ESTEIRA.md`
**Prova:** `grep -q '## Agentes' docs/entrega/ESTEIRA.md && grep -q '## Hooks' docs/entrega/ESTEIRA.md && grep -q '## MCPs' docs/entrega/ESTEIRA.md && grep -q '## Workflow' docs/entrega/ESTEIRA.md`

### CA-02: o mapa diz onde cada peça mora
**Prova:** `grep -q '.claude/agents' docs/entrega/ESTEIRA.md && grep -q '.codex/agents' docs/entrega/ESTEIRA.md`
**Prova:** `grep -q '~/.claude/settings.json' docs/entrega/ESTEIRA.md && grep -q '~/.claude.json' docs/entrega/ESTEIRA.md && grep -q '.codex/config.toml' docs/entrega/ESTEIRA.md`
**Prova:** `grep -q 'esteira/instalado.json' docs/entrega/ESTEIRA.md`

### CA-03: há seção de reprodução em máquina nova, com os três modelos
**Prova:** `grep -q 'Reproduzir numa máquina nova' docs/entrega/ESTEIRA.md`
**Prova:** `grep -q 'Modelo — hooks do ai-memory' docs/entrega/ESTEIRA.md && grep -q 'Modelo — MCP no Claude' docs/entrega/ESTEIRA.md && grep -q 'Modelo — MCP no Codex' docs/entrega/ESTEIRA.md`

### CA-04: os modelos são sanitizados — sem URL privada nem caminho de máquina
**Prova:** `! grep -q 'aponta.cloud' docs/entrega/ESTEIRA.md`
**Prova:** `! grep -q '/home/alfredo' docs/entrega/ESTEIRA.md`

### CA-05: o mapa é descobrível pelo README
**Prova:** `grep -q 'docs/entrega/ESTEIRA.md' README.md`

## Fora desta entrega

- Limpeza da config de máquina (tirar a duplicação do `ai-memory`, alinhar a paridade `snkia-mcp`/`hostinger` entre Claude e Codex) — é a frente "limpeza de config", fora do repositório.
- Reorganizar os arquivos do kit (`.claude/`, `.agents/`, `.codex/`) — exige o instalador do kit e regenerar o `esteira/instalado.json`.

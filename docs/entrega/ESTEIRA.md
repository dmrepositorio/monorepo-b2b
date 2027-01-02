# Esteira de desenvolvimento — mapa e gestão

Mapa único da esteira: onde cada peça mora e como reproduzir numa máquina nova. A esteira roda em dois ambientes — **Claude Code** e **Codex** — e se apoia em quatro peças: **agentes**, **hooks**, **MCPs** e o **workflow** (o fluxo de entrega).

Duas regras de ouro:

- **Arquivos do kit não se editam à mão.** Agente, skill e fluxo vivem em `.claude/`, `.agents/` e `.codex/`, protegidos pelo manifesto `esteira/instalado.json` (contrato 74, por sha256). Mudança neles é feita pelo **instalador do kit**, que reescreve os arquivos e o manifesto. Editar à mão quebra o contrato.
- **Segredo fica fora do repositório.** Este repo é público. Token, URL privada e caminho de máquina **não** são versionados: moram na config da máquina (`~/.claude.json`, `~/.claude/settings.json`, `~/.codex/config.toml`). No repo só entram modelos com marcadores (`<ASSIM>`).

## Agentes

Seis papéis `dm_*`, espelhados nos dois ambientes:

- **Claude:** `.claude/agents/*.md`
- **Codex:** `.codex/agents/*.toml`

| Papel | O que faz |
|---|---|
| `dm_triagem` | Qualifica a demanda; separa diagnóstico, correção curta e entrega completa |
| `dm_arquiteto` | Desenha a menor mudança viável e divide o plano por resultado verificável |
| `dm_developer` | Implementa uma fatia autorizada, com teste primeiro e prova por critério |
| `dm_qualidade` | Revisão independente: procura contraexemplos e confere as provas no SHA avaliado |
| `dm_entrega` | Confere a prontidão para integração (versão integrada × publicada × validada) |
| `dm_lider` | Prioriza o trabalho, resolve bloqueios e preserva a independência da revisão |

Independência (regra do projeto): **quem implementa não aprova o próprio trabalho; quem revisa não altera o código.** Geridos pelo kit (no manifesto do contrato 74).

## Hooks

Os **10 eventos de ciclo de vida** do `ai-memory` (memória de projeto):

`SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `PreCompact`, `Stop`, `SessionEnd`, `SubagentStart`, `SubagentStop`.

- **Onde:** `~/.claude/settings.json` (**global, na máquina**) — **não** no repositório.
- **Por quê global:** chamam um binário por caminho absoluto e uma URL de servidor privada. Num repo público isso não pode ser versionado.
- **Config local de projeto:** `.claude/settings.local.json` (não versionada) guarda ajustes só desta máquina.
- **Codex:** usa outro mecanismo (`config.toml`); não tem os hooks de ciclo do Claude.

O `settings.json` versionado do projeto (`.claude/settings.json`) guarda só `permissions` — sem hook, sem segredo.

## MCPs

| Servidor | Claude Code | Codex |
|---|---|---|
| `ai-memory` | `~/.claude.json` (global **e** projeto) | `.codex/config.toml` (projeto) e `~/.codex/config.toml` (global) |
| `snkia-mcp` (Sankhya) | `~/.claude.json` (global) | **ausente** — lacuna de paridade |
| `hostinger` | ausente | `~/.codex/config.toml` (global) |

Observações de gestão:

- `ai-memory` aparece **duplicado** no Claude (global + projeto em `~/.claude.json`); convém manter um só escopo.
- **Paridade incompleta:** o `snkia-mcp` só existe no Claude; o `hostinger` só no Codex. Alinhar é decisão da frente "limpeza de config".
- Por quê fora do repo: MCP carrega token/URL. A config fica na máquina; no repo, só o modelo abaixo.

## Workflow (a esteira)

O caminho de uma entrega, do pedido ao ar:

1. **SPEC antes do código** — `docs/specs/NN-*.md`, com critérios `CA-NN` e prova por comando. A linha `Spec: docs/specs/<arquivo>.md` vai no commit.
2. **Implementação** numa branch: mudança de comportamento precisa de teste que falha antes e passa depois.
3. **Contrato** — `scripts/qa/contrato.py` (`conferir` e `provar`) roda as provas dos `CA-NN`.
4. **QA independente** — o agente `dm_qualidade` (que não implementou) revisa o SHA exato, roda `contrato.py provar`, procura contraexemplos e posta o parecer (`QA: APROVADO/REPROVADO <sha>`) no PR.
5. **CI hospedado** — `.github/workflows/ci.yml`: "Qualidade" + "Varredura de segredos" (gitleaks). Verde habilita a fila nativa.
6. **Merge pela fila nativa** (só com ok explícito de quem responde pelo projeto) → **CD** `.github/workflows/deploy.yml` no runner `alone-cd` publica na VPS (`conferir` → `publicar`, com ensaio/backup/rollback como freio).

Peças de apoio do fluxo:

- Skill que descreve o fluxo: `.claude/skills/fluxo-engenharia/`.
- Integridade do kit: `esteira/instalado.json` (135 arquivos, contrato 74).
- **Regenerar o kit:** re-clonar `ia-skills-kit` e `guia-seguro` (os repos-fonte) e rodar o instalador do kit, que reescreve os arquivos do kit e o `esteira/instalado.json`. Ver o README do `ia-skills-kit`.

## Reproduzir numa máquina nova

Passo a passo:

1. Clonar os repos do produto: `monorepo-b2b` e `app-b2b`.
2. App Flutter: apontar o `app-b2b/android/local.properties` para o SDK local em `ambiente/ferramentas` (Flutter + Android SDK).
3. **MCPs:** configurar na config da máquina (não no repo) — modelos abaixo.
4. **Hooks do ai-memory:** configurar em `~/.claude/settings.json` — modelo abaixo.
5. Preencher os marcadores (`<...>`) com o caminho do binário e a URL do servidor, que você **não** versiona. O jeito prático é copiar as linhas exatas de uma máquina que já funciona, trocando só o que é segredo.

### Modelo — hooks do ai-memory (`~/.claude/settings.json`)

Estrutura (um bloco por evento; copie o comando exato de uma máquina pronta):

```jsonc
{
  "hooks": {
    "SessionStart":   [{ "hooks": [{ "type": "command", "command": "<CAMINHO_DO_BINARIO_AI_MEMORY> <SUBCOMANDO> --server-url <URL_DO_SERVIDOR_AI_MEMORY>" }] }],
    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "<...>" }] }]
    // ...os 10 eventos listados na seção Hooks
  }
}
```

### Modelo — MCP no Claude (`~/.claude.json`, escopo usuário)

```jsonc
{
  "mcpServers": {
    "ai-memory": { "command": "<BINARIO>", "args": ["<...>"], "env": { "<VAR>": "<VALOR_SECRETO>" } },
    "snkia-mcp": { "command": "<BINARIO>", "args": ["<...>"], "env": { "<TOKEN>": "<VALOR_SECRETO>" } }
  }
}
```

### Modelo — MCP no Codex (`config.toml`)

```toml
[mcp_servers.ai-memory]
command = "<BINARIO>"
args = ["<...>"]
# env/headers com segredo ficam aqui, fora do git
```

> Mantenha os valores reais (caminho, URL, token) só na máquina. No repositório público, só os modelos acima.

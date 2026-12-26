# SPEC: CLAUDE.md versionado com o ponteiro para o AGENTS.md

O `CLAUDE.md` estava no `.gitignore`. Quem clonava o repositório não recebia as regras dos agentes pelo Claude Code, e a conferência do kit acusava sempre um arquivo a atualizar. Continuação da issue #74.

### CA-01: o CLAUDE.md é versionado e só aponta para o AGENTS.md
As regras ficam num lugar só, o `AGENTS.md`, como no app-b2b.

**Prova:** `git ls-files --error-unmatch CLAUDE.md && test "$(cat CLAUDE.md)" = "@AGENTS.md"`

### CA-02: o .gitignore não ignora mais o CLAUDE.md
Sem isso, a próxima mudança no arquivo ficaria fora do git em silêncio.

**Prova:** `! git check-ignore -q CLAUDE.md`

### CA-03: nada do produto nem da esteira muda
Aplicações, imagens, CI, QA, fila e publicação ficam iguais aos do ramo principal.

**Prova:** `git diff --quiet origin/main...HEAD -- apps scripts .github/workflows Dockerfile Dockerfile.web Dockerfile.front package.json pnpm-lock.yaml`

## Fora desta entrega
Mudar o conteúdo do `AGENTS.md` ou das regras do kit.

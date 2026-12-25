# SPEC: regras, agentes e memória do kit no repositório

As regras e os agentes deixam de existir só no alone e passam a valer em qualquer cópia do repositório.

### CA-01: os arquivos do kit são os do catálogo, sem mudança local
Assim a próxima atualização troca só o que o kit mudou. Cada arquivo confere com o registro da instalação.

**Prova:** `python3 -B -c "import json,hashlib,pathlib; a=json.load(open('esteira/instalado.json'))['arquivos']; assert len(a) > 100; assert all(hashlib.sha256(pathlib.Path(n).read_bytes()).hexdigest() == h for n, h in a.items())"`

### CA-02: nada do produto nem da esteira atual muda
Aplicações, imagens, CI, QA, fila e publicação ficam iguais aos do ramo principal.

**Prova:** `git diff --quiet origin/main...HEAD -- apps scripts .github/workflows Dockerfile Dockerfile.web Dockerfile.front package.json pnpm-lock.yaml`

### CA-03: as regras próprias do B2B continuam valendo
O `AGENTS.md` aponta para as regras do kit e guarda o que é só daqui: autorizações, Sankhya, `CA-NN`, exemplos do que reprova e limite de reprovações.

**Prova:** `for t in docs/entrega/REGRAS.md JSESSIONID 'CA-NN' 'disco cheio' 'segunda reprovação' 'Social-Distribuidora' 'etiqueta .fila.'; do grep -q "$t" AGENTS.md || exit 1; done`

### CA-04: a memória do projeto tem um nome só
Agentes em qualquer pasta ou máquina gravam e leem no mesmo projeto do ai-memory.

**Prova:** `python3 -B -c "import tomllib; assert tomllib.load(open('.ai-memory.toml','rb')) == {'workspace': 'default', 'project': 'b2b_dm'}"`

## Fora desta entrega
Trocar o QA e a fila atuais pelos do kit. Juntar na memória o que já foi gravado com outros nomes.

## Limites aceitos
- Depois do merge, a cópia do alone tem `AGENTS.md`, `.codex` e `.agents` fora do git. Eles precisam sair do caminho, com cópia guardada, antes de atualizar a pasta.
- O QA atual lê o agente `dm_qualidade` da pasta do alone. Depois dessa atualização ele passa a usar o do kit.

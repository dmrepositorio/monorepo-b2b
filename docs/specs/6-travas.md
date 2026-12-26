# SPEC: travas automáticas

**Situação:** autorizada em 26/12/2026. A issue é a #6 do repositório `guia-seguro`, onde o kit e os testes das travas vivem.

O projeto recebe a versão 1.2.0 do kit: as travas do Claude e do Codex e o `CLAUDE.md`, que faz o Claude ler o `AGENTS.md`. Nenhum código do produto muda.

### CA-01: o Claude bloqueia senhas e pergunta antes de publicar
Abrir arquivo de senha é bloqueado. Merge, etiqueta `fila` e envio direto ao `main` pedem aprovação.

**Prova:** `python3 -c "import json; p=json.load(open('.claude/settings.json'))['permissions']; assert {'Read(**/.env)','Read(**/*.env)','Read(**/*.pem)','Read(**/*.jks)','Read(**/key.properties)'} <= set(p['deny']); assert {'Bash(gh pr merge *)','Bash(gh pr edit *--add-label*fila*)','Bash(git push * main)','Bash(git push *:main)'} <= set(p['ask'])"`

### CA-02: o Codex pergunta antes de publicar
Merge, edição de PR e envio direto ao `main` pedem aprovação. Enviar branch de trabalho, não.

**Prova:** `python3 -c "r=[]; exec(open('.codex/rules/kit.rules').read(), dict(prefix_rule=lambda **k: r.append(k))); q=[k['pattern'] for k in r if k['decision']=='prompt']; assert len(q)==len(r)==4 and ['gh','pr','merge'] in q and ['gh','pr','edit'] in q; assert all('main' in p[-1] for p in q if p[0]=='git')"`

### CA-03: a configuração que já existia continua
As nove permissões e a pasta adicional que o projeto já tinha continuam no arquivo. A limpeza das que são de outra máquina fica para outra entrega.

**Prova:** `python3 -c "import json; p=json.load(open('.claude/settings.json'))['permissions']; assert len(p['allow'])==9 and len(p['additionalDirectories'])==1"`

## Limites
- No Codex, as regras só valem depois que a pessoa confia na pasta do projeto. Antes disso ele não avisa.
- No Codex, a leitura de senhas continua só como regra escrita.
- Um `git push` sem o nome do ramo não é reconhecido, e um script pode abrir o arquivo de senha.

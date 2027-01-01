"""Decide, na VPS, se uma versão do main pode ser publicada e quais imagens mudaram.

Roda na cópia instalada fora do repositório: um PR não consegue afrouxar a própria aprovação.
"""
import concurrent.futures
import json
import re
import subprocess

REPOSITORIO = 'dmrepositorio/monorepo-b2b'
DONO = REPOSITORIO.split('/')[0]
# Quem assina o parecer de QA. O dono do repo virou organização e organização não
# escreve comentário; o parecer vem do mantenedor (pessoa). Ampliar aqui se houver mais.
QA_AUTOR = 'alfredo-maia'
SERVICOS = ('api', 'painel', 'loja')
PARECER = re.compile(r'QA: (APROVADO|REPROVADO|BLOQUEADO) ([0-9a-f]{40})[ \r]*(?:\n|$)')

# Pastas que só entram em uma imagem. O que não estiver aqui nem em SEM_IMAGEM refaz as três.
SO_DE_UM = {
    'apps/api/': 'api',
    'Dockerfile': 'api',
    'apps/web/': 'painel',
    'Dockerfile.web': 'painel',
    'apps/front/': 'loja',
    'Dockerfile.front': 'loja',
}
# Arquivos de regra e documentação da raiz não entram em nenhuma imagem: mudá-los não refaz nada.
SEM_IMAGEM = ('.github/', 'docs/', 'scripts/ci/', 'scripts/cd/', 'scripts/qa/', 'eslint.config.mjs', '.prettierrc.json', '.gitignore', '.gitleaks.toml', 'AGENTS.md', 'CLAUDE.md', 'README.md')


class Recusado(Exception):
    pass


def imagens_afetadas(arquivos):
    """Serviços cuja imagem muda com esses arquivos, na ordem de SERVICOS."""
    afetados = set()
    for arquivo in arquivos:
        if any(arquivo == p or (p.endswith('/') and arquivo.startswith(p)) for p in SEM_IMAGEM):
            continue
        # Os package.json entram na instalação de todas as imagens.
        donos = [] if arquivo.endswith('package.json') else [
            s for p, s in SO_DE_UM.items() if arquivo == p or (p.endswith('/') and arquivo.startswith(p))
        ]
        afetados.update(donos or SERVICOS)
    return tuple(s for s in SERVICOS if s in afetados)


def parecer(comentarios, sha):
    """Último parecer do QA para a versão exata: primeira linha de um comentário do mantenedor.

    Aprovação editada não vale. Reprovação editada continua valendo: corrigir um texto não ressuscita a aprovação anterior.
    """
    ultimo = None
    for c in comentarios:
        if (c.get('user') or {}).get('login') != QA_AUTOR:
            continue
        m = PARECER.match(c.get('body') or '')
        if m and m.group(2) == sha:
            editado = c['created_at'] != c['updated_at']
            ultimo = None if editado and m.group(1) == 'APROVADO' else m.group(1)
    return ultimo


def do_ramo(execucoes, ramo):
    return [e for e in execucoes if e['head_branch'] == ramo and e['head_repository']['full_name'] == REPOSITORIO]


def ci_verde(execucoes, sha, ramo):
    """Vale a execução que começou por último nesta versão do ramo, com nenhuma ainda rodando.

    Repetir uma execução antiga mantém o número dela e muda a hora: por isso o que conta é a hora.
    """
    desta = [e for e in do_ramo(execucoes, ramo) if e['head_sha'] == sha]
    if not desta or any(e['status'] != 'completed' for e in desta):
        return False
    return max(desta, key=lambda e: (e['run_started_at'], e['run_number'], e['run_attempt']))['conclusion'] == 'success'


def pendencias(sha, pr, execucoes, comentarios):
    """Motivos para não publicar um commit do main. Vazio = liberado."""
    if not pr:
        return [f'{sha[:7]} entrou no main sem PR']
    cabeca = pr['head']['sha']
    faltas = []
    if not ci_verde(execucoes, cabeca, pr['head']['ref']):
        faltas.append(f"PR {pr['number']}: CI não está verde em {cabeca[:7]}")
    qa = parecer(comentarios, cabeca)
    if qa != 'APROVADO':
        faltas.append(f"PR {pr['number']}: QA {qa.lower() if qa else 'não avaliou'} {cabeca[:7]}")
    return faltas


def github_bruto(caminho, *opcoes):
    r = subprocess.run(['gh', 'api', *opcoes, f'repos/{REPOSITORIO}/{caminho}'],
                       capture_output=True, timeout=30, stdin=subprocess.DEVNULL)
    if r.returncode:
        raise Recusado(f'Não consegui conferir no GitHub: {r.stderr.decode().strip()[-200:]}')
    return r.stdout


def github(caminho, *opcoes):
    return json.loads(github_bruto(caminho, *opcoes))


def lista_completa(caminho, chave=None):
    """Todas as páginas de uma lista, ou da lista em `chave`. O --slurp do gh não existe nas versões mais antigas."""
    itens, pagina = [], 1
    while True:
        lote = github(f"{caminho}{'&' if '?' in caminho else '?'}per_page=100&page={pagina}")
        lote = lote[chave] if chave else lote
        itens += lote
        if len(lote) < 100:
            return itens
        pagina += 1


def execucoes_do_ci(sha):
    return lista_completa(f'actions/workflows/ci.yml/runs?head_sha={sha}&event=pull_request', 'workflow_runs')


def conferir_commit(sha):
    achados = [p for p in github(f'commits/{sha}/pulls')
               if p['merged_at'] and p['merge_commit_sha'] == sha and p['base']['ref'] == 'main']
    if not achados:
        return pendencias(sha, None, [], [])
    pr = achados[0]
    comentarios = lista_completa(f"issues/{pr['number']}/comments")
    # Fluxo nativo: o ruleset do GitHub garante que só entra no main pela fila de merge
    # com os checks obrigatórios verdes, então não exigimos a marca nem a etiqueta da
    # fila caseira — basta o PR mesclado no main com CI verde e QA aprovado no head.
    return pendencias(sha, pr, execucoes_do_ci(pr['head']['sha']), comentarios)


def exigir_aprovacao(commits):
    """Cada mudança ainda não publicada precisa ter CI verde e QA aprovado."""
    with concurrent.futures.ThreadPoolExecutor(8) as fila:
        faltas = [f for lista in fila.map(conferir_commit, commits) for f in lista]
    if faltas:
        raise Recusado('Falta aprovação:\n  ' + '\n  '.join(faltas))

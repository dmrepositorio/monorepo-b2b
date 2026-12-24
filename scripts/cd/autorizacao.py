"""Decide, na VPS, se uma versão do main pode ser publicada e quais imagens mudaram.

Roda na cópia instalada fora do repositório: um PR não consegue afrouxar a própria aprovação.
"""
import concurrent.futures
import io
import json
import re
import subprocess
import zipfile

REPOSITORIO = 'alfredo-maia/monorepo-b2b'
DONO = REPOSITORIO.split('/')[0]
SERVICOS = ('api', 'painel', 'loja')
ETIQUETA = 'fila'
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
SEM_IMAGEM = ('.github/', 'docs/', 'scripts/ci/', 'scripts/cd/', 'eslint.config.mjs', '.prettierrc.json', '.gitignore')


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
    """Último parecer do QA para a versão exata: primeira linha de um comentário do dono.

    Aprovação editada não vale. Reprovação editada continua valendo: corrigir um texto não ressuscita a aprovação anterior.
    """
    ultimo = None
    for c in comentarios:
        if (c.get('user') or {}).get('login') != DONO:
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


def etiquetado(numero):
    """(quando, por quem) a etiqueta que está no PR foi posta. None se não está."""
    posta = None
    for e in lista_completa(f'issues/{numero}/timeline'):
        if e.get('event') in ('labeled', 'unlabeled') and e['label']['name'] == ETIQUETA:
            posta = (e['created_at'], e['actor']['login']) if e['event'] == 'labeled' else None
    return posta


def veio_do_main(sha):
    """Só o merge de um PR no main. Estar na história do main não basta: outro ramo pode ter ido junto depois."""
    return any(p['merged_at'] and p['merge_commit_sha'] == sha and p['base']['ref'] == 'main' for p in github(f'commits/{sha}/pulls'))


def juncao_com_o_main(sha):
    """Se o commit é o main trazido para o PR pelo próprio GitHub, devolve a versão de antes. Senão, None."""
    commit = github(f'commits/{sha}')
    pais = [p['sha'] for p in commit['parents']]
    pelo_github = (commit.get('committer') or {}).get('login') == 'web-flow' and commit['commit']['verification']['verified']
    return pais[0] if pelo_github and len(pais) == 2 and veio_do_main(pais[1]) else None


def forcado_depois(numero, quando):
    """Houve envio forçado depois da etiqueta. É o único jeito de uma versão antiga voltar ao PR."""
    return any(e.get('event') == 'head_ref_force_pushed' and e['created_at'] >= quando for e in lista_completa(f'issues/{numero}/timeline'))


def autorizada(numero, sha, ramo, quando):
    """A etiqueta vale para a versão que estava no ramo quando foi posta e para as junções dela com o main.

    Usa o histórico de envios do GitHub, que traz a versão e a hora exatas. None = ele ainda não mostra esta versão.
    """
    # O histórico de envios pode atrasar e mostrar só a primeira passagem de uma versão que saiu e voltou.
    if forcado_depois(numero, quando):
        return False
    envios = github(f'activity?ref=refs/heads/{ramo}&per_page=100')
    if sha not in [e['after'] for e in envios]:
        return None
    anteriores = [e for e in envios if e['timestamp'] < quando]
    # Envio no mesmo segundo da etiqueta: não dá para saber qual veio antes, então não vale.
    if not anteriores or any(e['timestamp'] == quando for e in envios):
        return False
    etiquetada = max(anteriores, key=lambda e: e['timestamp'])['after']
    while sha and sha != etiquetada:
        sha = juncao_com_o_main(sha)
    return sha == etiquetada


def falta_da_etiqueta(pr):
    """Publicar exige a etiqueta do dono naquela versão, posta antes do merge."""
    posta = etiquetado(pr['number'])
    if posta and posta[1] == DONO and posta[0] < pr['merged_at'] and autorizada(pr['number'], pr['head']['sha'], pr['head']['ref'], posta[0]):
        return []
    return [f"PR {pr['number']}: a etiqueta {ETIQUETA} não autoriza {pr['head']['sha'][:7]}"]


def marca_da_fila(sha):
    """Texto que a fila deixa no merge. O botão do GitHub não deixa: assim um merge por fora não é publicado."""
    return f'Pela fila: {sha}'


def falta_da_fila(sha, pr):
    if marca_da_fila(pr['head']['sha']) in github(f'commits/{sha}')['commit']['message'].splitlines():
        return []
    return [f"PR {pr['number']}: merge feito fora da fila"]


def impressao_do_cd(sha):
    """SHA-256 do pacote, anotado pela execução do CD que o gerou.

    A chave de publicação não escreve no GitHub: sozinha, ela não consegue entregar outro conteúdo.
    """
    rodadas = github(f'actions/workflows/cd.yml/runs?head_sha={sha}&event=workflow_run&status=in_progress')['workflow_runs']
    for rodada in rodadas:
        anexos = github(f"actions/runs/{rodada['id']}/artifacts?name=impressao-{sha}")['artifacts']
        if anexos:
            ultimo = max(anexos, key=lambda a: a['id'])
            with zipfile.ZipFile(io.BytesIO(github_bruto(f"actions/artifacts/{ultimo['id']}/zip"))) as z:
                texto = z.read('impressao.txt').decode().strip()
            if re.fullmatch(r'[0-9a-f]{64}', texto):
                return texto
    raise Recusado('Nenhuma execução do CD em andamento gerou este pacote.')


def execucoes_do_ci(sha, evento):
    return lista_completa(f'actions/workflows/ci.yml/runs?head_sha={sha}&event={evento}', 'workflow_runs')


def conferir_commit(sha):
    achados = [p for p in github(f'commits/{sha}/pulls')
               if p['merged_at'] and p['merge_commit_sha'] == sha and p['base']['ref'] == 'main']
    if not achados:
        return pendencias(sha, None, [], [])
    pr = achados[0]
    comentarios = lista_completa(f"issues/{pr['number']}/comments")
    return falta_da_fila(sha, pr) + falta_da_etiqueta(pr) + pendencias(sha, pr, execucoes_do_ci(pr['head']['sha'], 'pull_request'), comentarios)


def exigir_aprovacao(versao, commits):
    """CI verde da própria versão no main e, para cada mudança ainda não publicada, CI e QA do PR."""
    with concurrent.futures.ThreadPoolExecutor(8) as fila:
        do_main = fila.submit(execucoes_do_ci, versao, 'push')
        faltas = [f for lista in fila.map(conferir_commit, commits) for f in lista]
    if not ci_verde(do_main.result(), versao, 'main'):
        faltas.append(f'O CI do main não está verde em {versao[:7]}')
    if faltas:
        raise Recusado('Falta aprovação:\n  ' + '\n  '.join(faltas))

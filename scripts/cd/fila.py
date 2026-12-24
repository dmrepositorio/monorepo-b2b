"""Fila de merge do B2B, no lugar da fila do GitHub, que não existe em repositório privado de conta pessoal.

A etiqueta `fila`, posta no PR pelo dono do repositório, autoriza o merge daquela versão. A fila leva um PR por
vez: junta com o main atual, espera o CI, pede o QA dessa junção e faz o merge. Se algo falhar, tira a etiqueta e
diz o motivo no PR. Roda no alone, numa cópia fora do repositório: `fila.py <comando do QA>`.
"""
import datetime
import subprocess
import sys
import time

from autorizacao import DONO, REPOSITORIO, Recusado, ci_verde, execucoes_do_ci, github, github_bruto, parecer

ETIQUETA = 'fila'
INTERVALO = 20
LIMITE = 40 * 60
TENTATIVAS_DO_QA = 2


class ForaDaFila(Exception):
    """Motivo definitivo, contado no PR. Falha de rede é Recusado: a fila só tenta de novo."""


def avisar(texto):
    print(f'{datetime.datetime.now():%d/%m %H:%M:%S} {texto}', flush=True)


def comentarios(numero):
    return [c for pagina in github(f'issues/{numero}/comments?per_page=100', '--paginate', '--slurp') for c in pagina]


def etiquetado(numero):
    """Última vez que a etiqueta foi posta: (quando, por quem)."""
    paginas = github(f'issues/{numero}/timeline?per_page=100', '--paginate', '--slurp')
    postas = [e for p in paginas for e in p if e.get('event') == 'labeled' and e['label']['name'] == ETIQUETA]
    if not postas:
        raise Recusado(f'PR {numero}: o GitHub ainda não mostra quem pôs a etiqueta.')
    return postas[-1]['created_at'], postas[-1]['actor']['login']


def em_ordem():
    """PRs com a etiqueta, por ordem de chegada: [(quando, por quem, número)]."""
    achados = github(f'issues?state=open&labels={ETIQUETA}&per_page=100')
    return sorted((*etiquetado(i['number']), i['number']) for i in achados if 'pull_request' in i)


def do_ramo(execucoes, ramo):
    return [e for e in execucoes if e['head_branch'] == ramo and e['head_repository']['full_name'] == REPOSITORIO]


def autorizada(sha, ramo, quando):
    """A etiqueta vale para o que já estava no PR e para as junções com o main feitas pelo GitHub depois.

    None = o CI desta versão ainda não apareceu, então não dá para saber quando ela chegou.
    """
    commit = github(f'commits/{sha}')
    pais = [p['sha'] for p in commit['parents']]
    pelo_github = (commit.get('committer') or {}).get('login') == 'web-flow' and commit['commit']['verification']['verified']
    if pelo_github and len(pais) == 2 and github(f'compare/{pais[1]}...main')['status'] in ('ahead', 'identical'):
        if autorizada(pais[0], ramo, quando):
            return True
    execucoes = do_ramo(execucoes_do_ci(sha, 'pull_request'), ramo)
    if not execucoes:
        return None
    return min(e['created_at'] for e in execucoes) <= quando


def juntar_com_main(numero, sha):
    try:
        github_bruto(f'pulls/{numero}/update-branch', '-X', 'PUT', '-f', f'expected_head_sha={sha}')
    except Recusado as erro:
        if 'conflict' in str(erro).lower():
            raise ForaDaFila('Conflito com o `main`.') from erro
        raise


def avancar(numero, quando, quem, pedir_qa):
    """Dá um passo com o PR da vez e devolve o que aconteceu. Quem chama repete até o merge."""
    if quem != DONO:
        raise ForaDaFila(f'A etiqueta precisa ser posta por @{DONO}.')
    pr = github(f'pulls/{numero}')
    if pr['draft'] or pr['base']['ref'] != 'main' or pr['head']['repo']['full_name'] != REPOSITORIO:
        raise ForaDaFila('Só entra PR pronto, deste repositório, para o `main`.')
    sha, ramo = pr['head']['sha'], pr['head']['ref']
    liberada = autorizada(sha, ramo, quando)
    if liberada is None:
        return 'esperando o CI começar'
    if not liberada:
        raise ForaDaFila('Entrou código novo depois da etiqueta.')
    if github(f'compare/main...{sha}')['behind_by']:
        juntar_com_main(numero, sha)
        return 'juntando com o main'
    execucoes = do_ramo(execucoes_do_ci(sha, 'pull_request'), ramo)
    if not execucoes or max(execucoes, key=lambda e: (e['run_number'], e['run_attempt']))['status'] != 'completed':
        return 'esperando o CI'
    if not ci_verde(execucoes, sha, ramo):
        raise ForaDaFila(f'O CI falhou em {sha[:7]}.')
    qa = parecer(comentarios(numero), sha)
    if qa == 'REPROVADO':
        raise ForaDaFila(f'O QA reprovou {sha[:7]}. O parecer está nos comentários.')
    if qa is None:
        pedir_qa(numero, sha)
        return 'QA pedido'
    github_bruto(f'pulls/{numero}/merge', '-X', 'PUT', '-f', f'sha={sha}', '-f', 'merge_method=merge')
    return 'merge feito'


def retirar(numero, motivo):
    avisar(f'PR {numero} saiu da fila: {motivo}')
    github_bruto(f'issues/{numero}/labels/{ETIQUETA}', '-X', 'DELETE')
    corpo = f'**Saiu da fila de merge.** {motivo}\n\nDepois de resolver, ponha a etiqueta `{ETIQUETA}` de novo.'
    github_bruto(f'issues/{numero}/comments', '-X', 'POST', '-f', f'body={corpo}')


class Fila:
    def __init__(self, comando_qa):
        self.comando_qa = comando_qa
        self.pedidos = {}
        self.desde = {}
        self.ultimo = None

    def pedir_qa(self, numero, sha):
        self.pedidos[sha] = self.pedidos.get(sha, 0) + 1
        if self.pedidos[sha] > TENTATIVAS_DO_QA:
            raise ForaDaFila('O QA não conseguiu dar um parecer.')
        avisar(f'PR {numero}: QA de {sha[:7]}')
        subprocess.run([*self.comando_qa, str(numero)], stdin=subprocess.DEVNULL, check=False, timeout=1200)

    def rodada(self):
        ordem = em_ordem()
        # Quem saiu e voltou recebe o prazo inteiro outra vez.
        self.desde = {n: t for n, t in self.desde.items() if n in {o[2] for o in ordem}}
        if not ordem:
            return
        quando, quem, numero = ordem[0]
        inicio = self.desde.setdefault(numero, time.monotonic())
        try:
            passo = avancar(numero, quando, quem, self.pedir_qa)
            if time.monotonic() - inicio > LIMITE and passo != 'merge feito':
                raise ForaDaFila(f'Passou de {LIMITE // 60} minutos {passo}.')
        except ForaDaFila as motivo:
            retirar(numero, str(motivo))
            return
        if (numero, passo) != self.ultimo:
            avisar(f'PR {numero}: {passo}. Na fila: {len(ordem)}')
        self.ultimo = (numero, passo)


def principal(comando_qa):
    fila = Fila(comando_qa)
    avisar('Fila ligada.')
    while True:
        try:
            fila.rodada()
        except (Recusado, subprocess.SubprocessError, ValueError) as erro:
            avisar(f'Tento de novo: {erro}')
        time.sleep(INTERVALO)


if __name__ == '__main__':
    principal(sys.argv[1:])

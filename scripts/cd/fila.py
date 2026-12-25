"""Fila de merge do B2B, no lugar da fila do GitHub, que não existe em repositório privado de conta pessoal.

A etiqueta `fila`, posta no PR pelo dono do repositório, autoriza o merge daquela versão. A fila leva um PR por
vez: junta com o main atual, espera o CI, pede o QA dessa junção, faz o merge e entrega à VPS. Se algo falhar, diz o
motivo no PR. Roda no alone, numa cópia fora do repositório: `fila.py <programa b2b>`.
"""
import datetime
import pathlib
import subprocess
import sys
import time

from autorizacao import (
    DONO, ETIQUETA, REPOSITORIO, Recusado, autorizada, ci_verde, do_ramo, etiquetado, execucoes_do_ci, github, github_bruto,
    lista_completa, marca_da_fila, parecer,
)

INTERVALO = 20
LIMITE = 40 * 60
TENTATIVAS_DO_QA = 2
# Última ponta do main que a fila já tentou entregar. Sobrevive a uma queda entre o merge e a entrega.
ENTREGUE = pathlib.Path(__file__).resolve().parent / 'entregue'


class ForaDaFila(Exception):
    """Motivo definitivo, contado no PR. Falha de rede é Recusado: a fila só tenta de novo."""


def avisar(texto):
    print(f'{datetime.datetime.now():%d/%m %H:%M:%S} {texto}', flush=True)


def em_ordem():
    """PRs com a etiqueta, por ordem de chegada: [(quando, por quem, número)]."""
    achados = github(f'issues?state=open&labels={ETIQUETA}&per_page=100')
    fila = []
    for i in achados:
        posta = etiquetado(i['number']) if 'pull_request' in i else None
        if posta:
            fila.append((*posta, i['number']))
    return sorted(fila)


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
    liberada = autorizada(numero, sha, ramo, quando)
    if liberada is None:
        return 'esperando o GitHub registrar a versão'
    if not liberada:
        raise ForaDaFila('O código mudou depois da etiqueta ou o PR teve envio forçado. No segundo caso, abra outro PR.')
    if github(f'compare/main...{sha}')['behind_by']:
        juntar_com_main(numero, sha)
        return 'juntando com o main'
    execucoes = do_ramo(execucoes_do_ci(sha), ramo)
    if not execucoes or any(e['status'] != 'completed' for e in execucoes):
        return 'esperando o CI'
    if not ci_verde(execucoes, sha, ramo):
        raise ForaDaFila(f'O CI falhou em {sha[:7]}.')
    qa = parecer(lista_completa(f'issues/{numero}/comments'), sha)
    if qa in ('REPROVADO', 'BLOQUEADO'):
        raise ForaDaFila(f'QA: {qa.lower()} em {sha[:7]}. O parecer está nos comentários.')
    if qa is None:
        pedir_qa(numero, sha)
        return 'QA pedido'
    # As consultas levam tempo: quem tirou a etiqueta nesse meio não pode ver o merge sair.
    if etiquetado(numero) != (quando, quem):
        return 'com a etiqueta mudada; confiro de novo'
    if parecer(lista_completa(f'issues/{numero}/comments'), sha) != 'APROVADO':
        return 'com o parecer do QA mudado; confiro de novo'
    github_bruto(f'pulls/{numero}/merge', '-X', 'PUT', '-f', f'sha={sha}', '-f', 'merge_method=merge',
                 '-f', f'commit_message={marca_da_fila(sha)}')
    return 'merge feito'


def retirar(numero, motivo):
    avisar(f'PR {numero} saiu da fila: {motivo}')
    github_bruto(f'issues/{numero}/labels/{ETIQUETA}', '-X', 'DELETE')
    corpo = f'**Saiu da fila de merge.** {motivo}\n\nDepois de resolver, ponha a etiqueta `{ETIQUETA}` de novo.'
    github_bruto(f'issues/{numero}/comments', '-X', 'POST', '-f', f'body={corpo}')


class Fila:
    def __init__(self, programa):
        self.programa = programa
        self.pedidos = {}
        self.desde = {}
        self.ultimo = None

    def pedir_qa(self, numero, sha):
        self.pedidos[sha] = self.pedidos.get(sha, 0) + 1
        if self.pedidos[sha] > TENTATIVAS_DO_QA:
            raise ForaDaFila('O QA não conseguiu dar um parecer.')
        avisar(f'PR {numero}: QA de {sha[:7]}')
        # Adianta a geração enquanto o QA lê. Se falhar aqui, a entrega gera de novo.
        subprocess.Popen([self.programa, 'preparar', sha], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        subprocess.run([self.programa, 'qa', str(numero)], stdin=subprocess.DEVNULL, check=False, timeout=1200)

    def entregar_o_main(self):
        """Entrega a ponta do main. Só o merge feito pela fila é publicado, e só conta como entregue depois do aviso no PR."""
        ponta = github('commits/main')
        sha, anterior = ponta['sha'], ENTREGUE.read_text().strip() if ENTREGUE.exists() else None
        if sha == anterior:
            return
        if anterior and marca_da_fila('') in ponta['commit']['message']:
            prs = [pr['number'] for pr in github(f'commits/{sha}/pulls') if pr['merge_commit_sha'] == sha]
            if not prs:
                # Sem o PR à vista, a VPS recusaria e não haveria onde avisar. Tento na próxima rodada.
                avisar(f'Esperando o GitHub mostrar o PR de {sha[:7]}')
                return
            avisar(f'Entregando {sha[:7]}')
            r = subprocess.run([self.programa, 'publicar'], stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=3000)
            avisar(r.stdout.strip())
            corpo = f"{'**Entregue à VPS.**' if r.returncode == 0 else '**O merge foi feito, mas a entrega falhou.** Para repetir: `./b2b publicar`.'}\n\n```\n{r.stdout.strip()[-1500:]}\n```"
            github_bruto(f'issues/{prs[0]}/comments', '-X', 'POST', '-f', f'body={corpo}')
        ENTREGUE.write_text(sha + '\n')

    def rodada(self):
        self.entregar_o_main()
        ordem = em_ordem()
        # Quem saiu e voltou recebe o prazo inteiro outra vez.
        self.desde = {n: t for n, t in self.desde.items() if n in {o[2] for o in ordem}}
        if not ordem:
            return
        quando, quem, numero = ordem[0]
        inicio = self.desde.setdefault(numero, time.monotonic())
        try:
            try:
                passo = avancar(numero, quando, quem, self.pedir_qa)
            except Recusado as erro:
                # Pode ser rede ou uma recusa do GitHub que não passa nunca: o prazo decide.
                passo = f'sem conseguir avançar ({erro})'
            if time.monotonic() - inicio > LIMITE and passo != 'merge feito':
                raise ForaDaFila(f'Passou de {LIMITE // 60} minutos {passo}.')
        except ForaDaFila as motivo:
            self.pedidos.clear()
            retirar(numero, str(motivo))
            return
        if (numero, passo) != self.ultimo:
            avisar(f'PR {numero}: {passo}. Na fila: {len(ordem)}')
        self.ultimo = (numero, passo)
        if passo == 'merge feito':
            self.entregar_o_main()


def principal(programa):
    fila = Fila(programa)
    avisar('Fila ligada.')
    while True:
        try:
            fila.rodada()
        except (Recusado, subprocess.SubprocessError, ValueError) as erro:
            avisar(f'Tento de novo: {erro}')
        time.sleep(INTERVALO)


if __name__ == '__main__':
    principal(sys.argv[1])

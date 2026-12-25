#!/usr/bin/env python3
"""Gera no alone as imagens que mudaram e entrega à VPS. Roda numa cópia fora do repositório, chamada pela fila.

Uso: entregar.py preparar <commit>   adianta a geração enquanto o QA confere
     entregar.py publicar            entrega a ponta do main

A VPS decide: diz o que mudou, só se estiver aprovado, e confere tudo de novo ao receber.
"""
import os
import pathlib
import re
import subprocess
import sys
import tempfile
import time

from autorizacao import SERVICOS, Recusado, imagens_afetadas

AQUI = pathlib.Path(__file__).resolve().parent
REPO = AQUI.parent.parent / 'monorepo-b2b'
CONFIG = AQUI.parent / 'entrega'
# Os valores vão pelo ambiente do processo, para a chave da API não aparecer na lista de processos.
RECEITAS = {
    'api': (),
    'painel': ('-f', 'Dockerfile.web', '--build-arg', 'VITE_API_KEY', '--build-arg', 'VITE_API_URL'),
    'loja': ('-f', 'Dockerfile.front', '--build-arg', 'API_KEY', '--build-arg', 'API_URL', '--build-arg', 'NEXT_PUBLIC_SITE_URL'),
}


def git(*args):
    return subprocess.run(['git', '-C', str(REPO), *args], check=True, capture_output=True, text=True, timeout=120).stdout


def ssh(comando):
    return ['ssh', '-F', str(CONFIG / 'ssh'), 'vps', comando]


def ambiente():
    linhas = (CONFIG / 'producao.env').read_text().splitlines()
    v = dict(l.split('=', 1) for l in linhas if '=' in l)
    return {**os.environ, 'API_KEY': v['API_KEY'], 'VITE_API_KEY': v['API_KEY'], 'VITE_API_URL': '/api',
            'API_URL': 'http://api:8000/api', 'NEXT_PUBLIC_SITE_URL': f"https://{v['DOMINIO']}"}


def imagem(servico, commit):
    return f'b2b-cd-{servico}:{commit}'


def gerar(commit, novas):
    """Gera ao mesmo tempo, a partir do commit exato e não da pasta de trabalho."""
    with tempfile.TemporaryDirectory() as pasta, open(CONFIG / 'geracao.log', 'w') as log:
        subprocess.run(f'set -o pipefail; git -C "{REPO}" archive {commit} | tar x -C "{pasta}"', shell=True, executable='/bin/bash', check=True, timeout=120)
        env = ambiente()
        processos = {s: subprocess.Popen(['docker', 'build', '-q', '-t', imagem(s, commit), *RECEITAS[s], '.'], cwd=pasta, env=env, stdout=log, stderr=log)
                     for s in novas}
        falhas = [s for s, p in processos.items() if p.wait()]
    if falhas:
        raise Recusado(f'Não gerou: {", ".join(falhas)}. Detalhe em entrega/geracao.log, no alone.')


def apagar(commit, servicos):
    """Tira só o nome da imagem. O cache da geração fica, e é ele que deixa a próxima rápida."""
    subprocess.run(['docker', 'rmi', *(imagem(s, commit) for s in servicos)], capture_output=True)


def preparar(commit):
    git('fetch', '-q', 'origin', 'main', commit)
    novas = imagens_afetadas(git('diff', '--name-only', '--no-renames', f'origin/main...{commit}').splitlines())
    if novas:
        try:
            gerar(commit, novas)
        finally:
            apagar(commit, novas)


def perguntar(commit, vezes=6):
    """O que a VPS quer receber. Insiste: logo depois do merge, o GitHub pode ainda não mostrar o PR."""
    for tentativa in range(vezes):
        if tentativa:
            time.sleep(5)
        r = subprocess.run(ssh(f'conferir {commit}'), capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=300)
        linhas = r.stdout.strip().splitlines()
        if r.returncode == 0 and linhas and re.fullmatch(rf'IMAGENS:( ({"|".join(SERVICOS)}))*', linhas[-1]):
            print('\n'.join(linhas[:-1]))
            return linhas[-1].split()[1:]
    raise Recusado(r.stdout.strip() or 'A VPS não respondeu.')


def enviar(commit, novas):
    guardar = subprocess.Popen(['docker', 'save', *(imagem(s, commit) for s in novas)], stdout=subprocess.PIPE)
    apertar = subprocess.Popen(['zstd', '-q', '-T0', '-6', '-c'], stdin=guardar.stdout, stdout=subprocess.PIPE)
    guardar.stdout.close()
    r = subprocess.run(ssh(f'publicar {commit}'), stdin=apertar.stdout, capture_output=True, text=True, timeout=1800)
    apertar.stdout.close()
    print(r.stdout.strip())
    if any((guardar.wait(), apertar.wait(), r.returncode)):
        raise Recusado('A VPS não publicou esta versão.')


def publicar():
    git('fetch', '-q', 'origin', 'main')
    commit = git('rev-parse', 'origin/main').strip()
    novas = perguntar(commit)
    if not novas:
        return
    try:
        gerar(commit, novas)
        enviar(commit, novas)
    finally:
        apagar(commit, novas)


def principal(args):
    os.umask(0o077)
    try:
        if len(args) == 2 and args[0] == 'preparar' and re.fullmatch('[0-9a-f]{40}', args[1]):
            preparar(args[1])
        elif args == ['publicar']:
            publicar()
        else:
            print(__doc__)
            return 2
    except (Recusado, OSError) as erro:
        print(erro)
        return 1
    except subprocess.SubprocessError as erro:
        print(f'{type(erro).__name__} em {erro.cmd[0] if isinstance(erro.cmd, list) else "git archive"}')
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(principal(sys.argv[1:]))

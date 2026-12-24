#!/usr/bin/env python3
"""Recebe na VPS a versão gerada pelo CD. É o único comando que a chave de publicação consegue rodar.

A cópia em uso fica fora do repositório (instancias/svassistec/cd) e só muda à mão: um PR não altera
quem o recebe. O arquivo `modo` ao lado dela decide: `ensaio` testa tudo numa cópia isolada do banco e
não troca nada; `real` publica depois desse mesmo ensaio.

Comandos aceitos: `conferir <commit>`, que diz se está aprovado e quais imagens gerar, e
`publicar <commit>`, que confere de novo e lê essas imagens (docker save + zstd) da entrada padrão.
"""
import datetime
import fcntl
import gzip
import hashlib
import json
import os
import pathlib
import re
import secrets
import shutil
import signal
import subprocess
import sys
import tarfile
import tempfile
import time
import traceback

from autorizacao import SERVICOS, Recusado, exigir_aprovacao, imagens_afetadas, impressao_do_cd

AQUI = pathlib.Path(__file__).resolve().parent
INSTANCIA = AQUI.parent
REPO = INSTANCIA.parent.parent / 'monorepo-b2b'
MAXIMO = 4 * 1024**3
LIVRE_MINIMO = 8 * 1024**3
RESERVA = 512 * 1024**2
MIGRAR = 'prisma/migrations/aplicar-manuais.js'
MIGRACAO = 'b2b-cd-migracao'
CHAVES = pathlib.Path.home() / '.ssh/authorized_keys'


def interpretar(comando):
    """Só duas formas exatas; qualquer outra coisa é recusada."""
    m = re.fullmatch(r'(conferir|publicar) ([0-9a-f]{40})', comando or '')
    if not m:
        raise Recusado('Comando não permitido.')
    return m.groups()


def conferir_chave():
    """A chave de publicação (chave.pub, ao lado) só pode abrir este programa. Se alguém afrouxar isso, nada roda."""
    tipo, chave = (AQUI / 'chave.pub').read_text().split()[:2]
    linhas = [l for l in CHAVES.read_text().splitlines() if chave in l]
    certa = f'restrict,command="{AQUI}/receber_versao.py" {tipo} {chave}'
    if not linhas or any(l != certa and not l.startswith(certa + ' ') for l in linhas):
        raise Recusado('A chave de publicação não está restrita a este programa.')


def nomes_no_pacote(caminho):
    """Todos os nomes que o docker load criaria, nos dois formatos de índice."""
    nomes = set()
    with tarfile.open(caminho) as t:
        membros = {m.name.removeprefix('./'): m for m in t}
        for nome in ('manifest.json', 'index.json', 'repositories'):
            if nome not in membros:
                continue
            dado = json.load(t.extractfile(membros[nome]))
            if nome == 'manifest.json':
                for item in dado:
                    nomes.update(item.get('RepoTags') or [])
            elif nome == 'repositories':
                nomes.update(f'{r}:{tag}' for r, tags in dado.items() for tag in tags)
            else:
                for item in dado.get('manifests', []):
                    notas = item.get('annotations') or {}
                    completo = notas.get('io.containerd.image.name')
                    if completo:
                        nomes.add(completo.removeprefix('docker.io/library/'))
    return nomes


def conferir_pacote(caminho, commit, novas):
    esperado = {f'b2b-cd-{s}:{commit}' for s in novas}
    achado = nomes_no_pacote(caminho)
    if achado != esperado:
        raise Recusado(f'O pacote deveria ter só {sorted(esperado)}; veio {sorted(achado)}')


def rodar(*cmd, **kw):
    kw.setdefault('check', True)
    kw.setdefault('stdin', subprocess.DEVNULL)
    kw.setdefault('timeout', 180)
    return subprocess.run([str(c) for c in cmd], text=True, capture_output=True, **kw)


def saida(*cmd, **kw):
    return rodar(*cmd, **kw).stdout.strip()


def resumo(erro):
    """O erro sem os argumentos do comando, que podem ter senha."""
    comando = getattr(erro, 'cmd', None)
    return f'{type(erro).__name__} em {" ".join(map(str, comando[:2]))}' if comando else str(erro)


def detalhe_de(erro):
    texto = getattr(erro, 'stderr', None) or ''
    return texto.decode(errors='replace') if isinstance(texto, bytes) else texto


def avisar(texto, detalhe=''):
    """O texto vai para o GitHub; o detalhe, que pode ter dado de cliente, fica só no registro da VPS.

    Nunca interrompe o trabalho: disco cheio ou conexão caída não podem impedir a volta.
    """
    if detalhe:
        texto += ' (detalhe em cd/publicacoes.log, na VPS)'
    linha = f'{datetime.datetime.now():%H:%M:%S} {texto}'
    try:
        with open(AQUI / 'publicacoes.log', 'a') as f:
            f.write(linha + '\n' + (detalhe[-3000:] + '\n' if detalhe else ''))
    except OSError:
        pass
    try:
        print(linha, flush=True)
    except OSError:
        sys.stdout = open(os.devnull, 'w')


def ambiente():
    linhas = (INSTANCIA / '.env').read_text().splitlines()
    return dict(l.split('=', 1) for l in linhas if '=' in l and not l.startswith('#'))


def versao_no_ar():
    return (AQUI / 'no-ar').read_text().strip()


def git(*args, **kw):
    return rodar('git', '-C', REPO, *args, **kw)


def conferir(commit):
    """Imagens que mudaram desde a versão no ar, só se tudo estiver aprovado. Vazio = nada a publicar."""
    no_ar = versao_no_ar()
    git('fetch', '-q', 'origin', 'main', timeout=120)
    if git('merge-base', '--is-ancestor', commit, 'origin/main', check=False).returncode:
        raise Recusado('A versão não está no main.')
    if git('merge-base', '--is-ancestor', no_ar, commit, check=False).returncode:
        raise Recusado('A versão é mais antiga que a que está no ar.')
    if commit == no_ar:
        avisar('Esta versão já está no ar.')
        return ()
    if git('rev-parse', 'origin/main').stdout.strip() != commit:
        avisar('O main já andou; quem publica é o CI da versão mais nova.')
        return ()
    commits = git('rev-list', '--first-parent', f'{no_ar}..{commit}').stdout.split()
    exigir_aprovacao(commit, commits)
    arquivos = git('diff', '--name-only', '--no-renames', '-z', no_ar, commit).stdout.split('\0')
    novas = imagens_afetadas([a for a in arquivos if a])
    avisar(f'Aprovada: {len(commits)} mudança(s) com CI e QA. Imagens novas: {", ".join(novas) or "nenhuma"}.')
    return novas


def receber(commit, pasta, novas):
    if shutil.disk_usage(INSTANCIA).free < LIVRE_MINIMO:
        raise Recusado('Pouco espaço livre na VPS.')
    pacote = pasta / 'versao.tar'
    impressao = hashlib.sha256()
    with open(pacote, 'wb') as destino:
        p = subprocess.Popen(['zstd', '-dcq'], stdin=sys.stdin.buffer, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        total = 0
        while bloco := p.stdout.read(1 << 20):
            total += len(bloco)
            if total > MAXIMO:
                p.kill()
                raise Recusado('Pacote grande demais.')
            impressao.update(bloco)
            destino.write(bloco)
        if p.wait():
            raise Recusado('O pacote chegou incompleto.')
    if impressao.hexdigest() != impressao_do_cd(commit):
        raise Recusado('O conteúdo não é o que o CD gerou.')
    conferir_pacote(pacote, commit, novas)
    rodar('docker', 'load', '-q', '-i', pacote, timeout=600)
    pacote.unlink()
    avisar(f'Recebido: {total // 1024**2} MB, {len(novas)} imagem(ns) conferida(s).')


def banco(*args):
    return ('docker', 'exec', 'b2b-svassistec-postgres-1', 'sh', '-c', *args)


def copiar_banco(destino):
    comando = banco('pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB"')
    # O erro do pg_dump pode citar dados: sem a captura, iria direto para o GitHub pela conexão.
    with gzip.open(destino, 'wb') as f, tempfile.TemporaryFile() as erros:
        p = subprocess.Popen(comando, stdout=subprocess.PIPE, stderr=erros, stdin=subprocess.DEVNULL)
        shutil.copyfileobj(p.stdout, f)
        if p.wait():
            erros.seek(0)
            avisar('O pg_dump falhou.', erros.read().decode(errors='replace'))
            raise Recusado('A cópia do banco falhou.')
    with gzip.open(destino, 'rb') as f:
        if b'PostgreSQL database dump complete' not in f.read()[-400:]:
            raise Recusado('A cópia do banco saiu incompleta.')


def esperar(tentativa, segundos, o_que):
    fim = time.monotonic() + segundos
    while time.monotonic() < fim:
        if tentativa():
            return
        time.sleep(2)
    raise Recusado(f'Não respondeu: {o_que}')


def imagem_atual(servico):
    return saida('docker', 'inspect', f'b2b-svassistec-{servico}-1', '--format', '{{.Image}}')


def ensaiar(commit, copia, novas):
    """Sobe a versão nova numa rede sem internet, com uma cópia do banco. A produção não participa."""
    imagens = {s: f'b2b-cd-{s}:{commit}' if s in novas else imagem_atual(s) for s in SERVICOS}
    env = ambiente()
    marca = f'b2b-ensaio-{commit[:12]}'
    senha = secrets.token_hex(12)
    url = f'postgresql://ensaio:{senha}@banco:5432/ensaio'
    subir = ('docker', 'run', '-d', '--network', marca, '--label', f'ensaio={marca}', '--memory', '1500m')

    def limpar():
        ids = saida('docker', 'ps', '-aq', '--filter', f'label=ensaio={marca}', check=False).split()
        if ids:
            rodar('docker', 'rm', '-fv', *ids, check=False)
        rodar('docker', 'network', 'rm', marca, check=False)

    def guardar_log(servico):
        r = rodar('docker', 'logs', '--tail', '25', f'{marca}-{servico}', check=False)
        if r.returncode == 0:
            avisar(f'Log do ensaio: {servico}', r.stdout + r.stderr)

    limpar()
    try:
        rodar('docker', 'network', 'create', '--internal', marca)
        rodar(*subir, '--name', f'{marca}-banco', '--network-alias', 'banco', '--tmpfs', '/var/lib/postgresql/data',
              '-e', 'POSTGRES_USER=ensaio', '-e', f'POSTGRES_PASSWORD={senha}', '-e', 'POSTGRES_DB=ensaio',
              'postgres:16-alpine')
        psql = ('docker', 'exec', '-i', f'{marca}-banco', 'psql', '-q', '-h', '127.0.0.1', '-U', 'ensaio', '-d', 'ensaio')
        esperar(lambda: rodar(*psql, '-c', 'select 1', check=False).returncode == 0, 60, 'banco do ensaio')
        with gzip.open(copia, 'rb') as f:
            # Dono e permissões da produção não existem aqui; o resto precisa entrar sem erro.
            sql = re.sub(rb'^ALTER .* OWNER TO .*;$', b'', f.read(), flags=re.M)
        r = subprocess.run([*psql, '-v', 'ON_ERROR_STOP=1'], input=sql, capture_output=True, timeout=600)
        if r.returncode:
            avisar('A cópia do banco não abriu no ensaio.', r.stderr.decode(errors='replace'))
            raise Recusado('Ensaio reprovado.')
        r = rodar('docker', 'run', '--rm', '--network', marca, '--label', f'ensaio={marca}', '-e', f'DATABASE_URL={url}',
                  '--entrypoint', 'node', imagens['api'], MIGRAR, check=False, timeout=300)
        if r.returncode:
            avisar('Migração falhou no ensaio.', r.stdout + r.stderr)
            raise Recusado('Ensaio reprovado.')
        avisar('Ensaio: migrações aplicadas na cópia do banco.')
        variaveis = {
            'api': {'NODE_ENV': 'production', 'HOST': '0.0.0.0', 'PORT': '8000', 'API_KEY': env['API_KEY'], 'DATABASE_URL': url,
                    'API_PUBLIC_URL': f"https://api-{env['DOMINIO']}/api"},
            'painel': {},
            'loja': {'API_KEY': env['API_KEY'], 'API_URL': 'http://api:8000/api', 'NEXT_PUBLIC_SITE_URL': f"https://{env['DOMINIO']}"},
        }
        for servico in SERVICOS:
            # As variáveis vão pelo ambiente do processo, para não aparecerem na lista de processos.
            itens = [p for nome in variaveis[servico] for p in ('-e', nome)]
            rodar(*subir, '--name', f'{marca}-{servico}', '--network-alias', servico, *itens, imagens[servico],
                  env={**os.environ, **variaveis[servico]})
            if servico == 'api':
                esperar(lambda: responde(f'{marca}-api', 'http://127.0.0.1:8000/api/health'), 120, 'API do ensaio')
        esperar(lambda: responde(f'{marca}-api', 'http://painel/'), 60, 'painel do ensaio')
        esperar(lambda: responde(f'{marca}-api', 'http://loja:3000/'), 90, 'loja do ensaio')
        avisar('Ensaio: API, painel e loja responderam.')
    except (Recusado, subprocess.SubprocessError):
        for s in SERVICOS:
            insistir(lambda s=s: guardar_log(s), 1)
        raise
    finally:
        insistir(limpar, 1)


def responde(conteiner, url):
    return rodar('docker', 'exec', conteiner, 'wget', '-q', '-T', '10', '-O', '/dev/null', url, check=False).returncode == 0


def compor(*args, **kw):
    return rodar('docker', 'compose', '--env-file', '.env', *args, cwd=INSTANCIA, **kw)


def no_ar_responde(dominio):
    for url in (f'https://{dominio}/', f'https://painel-{dominio}/', f'https://api-{dominio}/api/health'):
        r = rodar('curl', '-fsS', '-m', '15', '-o', '/dev/null', url, check=False)
        if r.returncode:
            return False
    return True


def subir_versao():
    compor('up', '-d', '--no-deps', '--no-build', '--wait', '--wait-timeout', '180', *SERVICOS, timeout=300)
    esperar(lambda: no_ar_responde(ambiente()['DOMINIO']), 90, 'endereços públicos')


def insistir(acao, vezes=3):
    """Tenta algumas vezes e diz se conseguiu, sem nunca interromper quem chama."""
    for tentativa in range(vezes):
        if tentativa:
            time.sleep(3)
        try:
            acao()
            return True
        except Exception as erro:
            avisar(f'Tentativa {tentativa + 1}: {resumo(erro)}', detalhe_de(erro))
    return False


def encerrar_migracao():
    """Uma migração que passou do prazo continuaria rodando sozinha. Confere, porque o rm não acusa toda falha."""
    rodar('docker', 'rm', '-f', MIGRACAO, check=False)
    if saida('docker', 'ps', '-aq', '--filter', f'name=^/{MIGRACAO}$'):
        raise Recusado('O contêiner da migração não saiu.')


def voltar(copia):
    """Devolve a versão anterior. Um passo que falha não impede os outros. Devolve o que não voltou."""
    # Recriar contêiner exige espaço: com o disco cheio, a reserva é o que permite voltar.
    faltou = [] if insistir(lambda: copia.with_name('reserva').unlink(missing_ok=True)) else ['reserva de disco não liberada']
    faltou += [s for s in SERVICOS
               if not insistir(lambda s=s: rodar('docker', 'tag', f'b2b-svassistec-{s}:antes-cd', f'b2b-svassistec-{s}:latest'))]
    if not insistir(encerrar_migracao):
        faltou.append('migração ainda rodando')
    if not insistir(subir_versao, 2):
        faltou.append('subida dos serviços')
    return faltou


def publicar(commit, copia, novas):
    curto = commit[:12]
    guardada = INSTANCIA / 'backups' / f'b2b-{datetime.datetime.now():%Y%m%d-%H%M%S}-antes-{curto}.sql.gz'
    shutil.copyfile(copia, guardada)
    guardada.chmod(0o600)
    with open(INSTANCIA / 'logs' / f'api-{datetime.datetime.now():%Y%m%d-%H%M%S}-antes-{curto}.log', 'w') as f:
        subprocess.run(['docker', 'logs', 'b2b-svassistec-api-1'], stdout=f, stderr=subprocess.STDOUT, check=False)
    # O ensaio e as cópias levam minutos: vale o modo de agora, não o do começo.
    if modo_da_vps() != 'real':
        raise Recusado('A VPS passou para ensaio no meio do caminho. Nada foi trocado.')
    with open(copia.with_name('reserva'), 'wb') as reserva:
        os.posix_fallocate(reserva.fileno(), 0, RESERVA)
    # Escrito antes da troca: depois dela só falta renomear, o que não depende de espaço em disco.
    registro = AQUI / 'no-ar.novo'
    registro.write_text(commit + '\n')
    for s in SERVICOS:
        rodar('docker', 'tag', imagem_atual(s), f'b2b-svassistec-{s}:antes-cd')
    try:
        # Dentro da proteção: falhar no meio deixaria serviços de versões diferentes.
        for s in novas:
            rodar('docker', 'tag', f'b2b-cd-{s}:{commit}', f'b2b-svassistec-{s}:latest')
        compor('run', '--rm', '--name', MIGRACAO, '--no-deps', '-T', '--entrypoint', 'node', 'api', MIGRAR, timeout=300)
        subir_versao()
        registro.replace(AQUI / 'no-ar')
    except Exception as erro:
        # Primeiro volta, depois conta: nada que possa falhar vem antes de restaurar, nem um segundo pedido de parada.
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
        faltou = voltar(copia)
        avisar(f'A troca falhou: {resumo(erro)}', detalhe_de(erro))
        if faltou:
            raise Recusado(f'VOLTA INCOMPLETA: {", ".join(faltou)}. Confira a VPS agora. Cópia do banco: {guardada.name}') from erro
        raise Recusado(f'Versão anterior no ar de novo. Cópia do banco: {guardada.name}') from erro
    avisar(f'No ar: {commit}. Cópia do banco: {guardada.name}')


def modo_da_vps():
    modo = (AQUI / 'modo').read_text().strip()
    if modo not in ('ensaio', 'real'):
        raise Recusado('Modo inválido na VPS.')
    return modo


def executar(commit):
    modo = modo_da_vps()
    novas = conferir(commit)
    if not novas:
        return
    with tempfile.TemporaryDirectory(dir=AQUI, ignore_cleanup_errors=True) as t:
        pasta = pathlib.Path(t)
        try:
            receber(commit, pasta, novas)
            copia = pasta / 'banco.sql.gz'
            copiar_banco(copia)
            ensaiar(commit, copia, novas)
            if modo == 'real':
                # O envio e o ensaio levam minutos: a etiqueta pode ter saído ou o main, andado.
                if conferir(commit) != novas:
                    return
                publicar(commit, copia, novas)
            else:
                avisar('ENSAIO APROVADO. Nada foi trocado na produção.')
        finally:
            # A limpeza nunca esconde o motivo da falha.
            for s in novas:
                insistir(lambda s=s: rodar('docker', 'rmi', f'b2b-cd-{s}:{commit}', check=False), 1)


def interromper(*_):
    raise Recusado('Interrompido.')


def principal():
    os.umask(0o077)
    # A conexão restrita não carrega o perfil, e o gh fica na pasta do usuário.
    os.environ['PATH'] = f"{pathlib.Path.home()}/.local/bin:{os.environ.get('PATH', '/usr/bin:/bin')}"
    signal.signal(signal.SIGHUP, signal.SIG_IGN)
    # Interrompido por fora: passa pelas limpezas em vez de deixar sobras.
    signal.signal(signal.SIGTERM, interromper)
    try:
        conferir_chave()
        acao, commit = interpretar(os.environ.get('SSH_ORIGINAL_COMMAND'))
        if acao == 'conferir':
            novas = conferir(commit)
            # O CD lê esta linha; as outras são só para quem acompanha.
            print('IMAGENS:', *novas)
            return 0
        with open(AQUI / 'trava', 'w') as trava:
            try:
                fcntl.flock(trava, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                raise Recusado('Já há uma publicação em andamento.') from None
            avisar(f'Versão {commit}')
            executar(commit)
        return 0
    except Recusado as erro:
        avisar(f'RECUSADO: {erro}')
    except (subprocess.SubprocessError, OSError) as erro:
        avisar(f'FALHOU: {resumo(erro)}', detalhe_de(erro))
    except Exception as erro:
        # Sem isto, o Python mandaria o erro inteiro pela conexão.
        avisar(f'FALHOU: {type(erro).__name__}', f'{erro}\n' + ''.join(traceback.format_tb(erro.__traceback__)))
    return 1


if __name__ == '__main__':
    sys.exit(principal())

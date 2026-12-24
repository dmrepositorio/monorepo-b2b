import contextlib
import gzip
import hashlib
import io
import json
import pathlib
import sys
import subprocess
import tarfile
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import receber_versao as rv  # noqa: E402
from receber_versao import Recusado, conferir_pacote, interpretar  # noqa: E402

A = 'a' * 40
CERTAS = [f'b2b-cd-{s}:{A}' for s in ('api', 'painel', 'loja')]


def pacote(pasta, tags, indice=None):
    caminho = pathlib.Path(pasta) / 'p.tar'
    arquivos = {'manifest.json': [{'RepoTags': [t]} for t in tags]}
    if indice is not None:
        arquivos['index.json'] = {
            'manifests': [{'annotations': {'io.containerd.image.name': f'docker.io/library/{t}'}} for t in indice]
        }
    with tarfile.open(caminho, 'w') as t:
        for nome, dado in arquivos.items():
            corpo = json.dumps(dado).encode()
            info = tarfile.TarInfo(nome)
            info.size = len(corpo)
            t.addfile(info, io.BytesIO(corpo))
    return caminho


class Recebedor(unittest.TestCase):
    def test_comandos_exatos(self):
        for acao in ('conferir', 'publicar'):
            self.assertEqual(interpretar(f'{acao} {A}'), (acao, A))
        for ruim in (None, '', 'bash', 'versao', f'publicar {A}; id', f'publicar {A}\nid', f'publicar {A}\n', 'publicar ../x', f'publicar {"A" * 40}'):
            with self.subTest(ruim), self.assertRaises(Recusado):
                interpretar(ruim)

    def test_aceita_so_as_imagens_esperadas(self):
        with tempfile.TemporaryDirectory() as p:
            conferir_pacote(pacote(p, CERTAS, CERTAS), A, rv.SERVICOS)
            conferir_pacote(pacote(p, CERTAS[1:2]), A, ('painel',))
            for tags, indice in (
                (CERTAS[:2], None),
                (CERTAS + ['postgres:16-alpine'], None),
                (CERTAS, CERTAS + ['postgres:16-alpine']),
                ([f'b2b-cd-api:{"b" * 40}', *CERTAS[1:]], None),
            ):
                with self.subTest(tags=tags, indice=indice), self.assertRaises(Recusado):
                    conferir_pacote(pacote(p, tags, indice), A, rv.SERVICOS)

    def test_conteudo_diferente_do_que_o_cd_gerou_nao_carrega(self):
        with tempfile.TemporaryDirectory() as p:
            corpo = pacote(p, CERTAS, CERTAS).read_bytes()
            comprimido = subprocess.run(['zstd', '-qc'], input=corpo, capture_output=True, check=True).stdout
            for impressao, carrega in ((hashlib.sha256(corpo).hexdigest(), True), ('0' * 64, False)):
                entrada = pathlib.Path(p) / 'entrada'
                entrada.write_bytes(comprimido)
                docker = mock.Mock()
                with self.subTest(carrega), entrada.open('rb') as f, mock.patch.multiple(
                    rv, INSTANCIA=pathlib.Path(p), rodar=docker, avisar=mock.Mock(), impressao_do_cd=lambda _: impressao, LIVRE_MINIMO=0
                ), mock.patch.object(rv.sys, 'stdin', mock.Mock(buffer=f)):
                    if carrega:
                        rv.receber(A, pathlib.Path(p), rv.SERVICOS)
                    else:
                        with self.assertRaises(Recusado):
                            rv.receber(A, pathlib.Path(p), rv.SERVICOS)
                    self.assertEqual(docker.called, carrega)

    def test_modo_ensaio_testa_e_para_antes_de_publicar(self):
        with tempfile.TemporaryDirectory() as p:
            (pathlib.Path(p) / 'modo').write_text('ensaio')
            passos = {n: mock.Mock() for n in ('receber', 'copiar_banco', 'ensaiar', 'publicar', 'compor', 'rodar')}
            with mock.patch.multiple(rv, AQUI=pathlib.Path(p), avisar=mock.Mock(), conferir=mock.Mock(return_value=('api',)), **passos):
                rv.executar(A)
        passos['ensaiar'].assert_called_once()
        passos['publicar'].assert_not_called()
        passos['compor'].assert_not_called()
        self.assertEqual([c.args[:2] for c in passos['rodar'].call_args_list], [('docker', 'rmi')])

    def test_ensaio_roda_isolado_e_limpa_tudo_mesmo_quando_falha(self):
        chamadas = []

        def docker(*cmd, **_):
            chamadas.append(cmd)
            return mock.Mock(returncode=1 if rv.MIGRAR in cmd else 0, stdout='', stderr='')

        with tempfile.TemporaryDirectory() as p:
            copia = pathlib.Path(p) / 'c.gz'
            copia.write_bytes(gzip.compress(b'select 1;'))
            with (
                mock.patch.multiple(rv, rodar=docker, avisar=mock.Mock(), saida=lambda *a, **k: 'id', ambiente=lambda: {}),
                mock.patch.object(rv.subprocess, 'run', return_value=mock.Mock(returncode=0)),
                self.assertRaises(Recusado),
            ):
                rv.ensaiar(A, copia, rv.SERVICOS)
        rede = f'b2b-ensaio-{A[:12]}'
        self.assertIn(('docker', 'network', 'create', '--internal', rede), chamadas)
        for c in chamadas:
            if c[:2] == ('docker', 'run'):
                self.assertEqual(c[c.index('--network') + 1], rede)
                self.assertNotIn('-v', c)
        self.assertEqual(chamadas[-1], ('docker', 'network', 'rm', rede))

    def ensaio(self, sem_resposta=None):
        """Roda o ensaio inteiro com o docker simulado; `sem_resposta` é o endereço que não responde."""
        chamadas = []

        def docker(*cmd, **kw):
            chamadas.append((cmd, kw.get('env') or {}))
            mudo = sem_resposta and cmd[:2] == ('docker', 'exec') and cmd[-1] == sem_resposta
            return mock.Mock(returncode=1 if mudo else 0, stdout='', stderr='')

        relogio = iter(range(0, 10**6, 20))
        with tempfile.TemporaryDirectory() as p:
            copia = pathlib.Path(p) / 'c.gz'
            copia.write_bytes(gzip.compress(b'select 1;'))
            with (
                mock.patch.multiple(rv, rodar=docker, avisar=mock.Mock(), imagem_atual=lambda s: f'atual-{s}',
                                    ambiente=lambda: {'API_KEY': 'k', 'DOMINIO': 'loja.exemplo', 'DATABASE_URL': 'postgresql://PRODUCAO'}),
                mock.patch.object(rv.subprocess, 'run', return_value=mock.Mock(returncode=0)),
                mock.patch.object(rv, 'time', mock.Mock(monotonic=lambda: next(relogio))),
            ):
                if sem_resposta:
                    with self.assertRaisesRegex(Recusado, 'Não respondeu'):
                        rv.ensaiar(A, copia, ('api', 'loja'))
                else:
                    rv.ensaiar(A, copia, ('api', 'loja'))
        return chamadas

    def conferir_isolamento(self, chamadas):
        rede = f'b2b-ensaio-{A[:12]}'
        comandos = [c for c, _ in chamadas]
        self.assertIn(('docker', 'network', 'create', '--internal', rede), comandos)
        self.assertEqual(comandos[-1], ('docker', 'network', 'rm', rede))
        for cmd, env in chamadas:
            self.assertNotIn('compose', cmd)
            self.assertFalse([p for p in cmd if 'b2b-svassistec' in str(p)], 'o ensaio não pode tocar na produção')
            if cmd[:2] == ('docker', 'run'):
                self.assertEqual([cmd[i + 1] for i, p in enumerate(cmd) if p == '--network'], [rede])
                self.assertFalse({'-v', '--volume', '--mount', '-p', '--publish', '-P'} & set(cmd))
                self.assertNotIn('PRODUCAO', ' '.join(map(str, cmd)) + env.get('DATABASE_URL', ''))

    def test_ensaio_sobe_api_painel_e_loja_isolados_e_limpa(self):
        chamadas = self.ensaio()
        self.conferir_isolamento(chamadas)
        subidas = {c[c.index('--network-alias') + 1]: (c, env) for c, env in chamadas if '--network-alias' in c}
        self.assertEqual({s: subidas[s][0][-1] for s in rv.SERVICOS},
                         {'api': f'b2b-cd-api:{A}', 'painel': 'atual-painel', 'loja': f'b2b-cd-loja:{A}'})
        self.assertRegex(subidas['api'][1]['DATABASE_URL'], r'^postgresql://ensaio:\w+@banco:5432/ensaio$')
        self.assertEqual(subidas['loja'][1]['API_URL'], 'http://api:8000/api')
        ouvidos = [c[-1] for c, _ in chamadas if 'wget' in c]
        self.assertEqual(ouvidos, ['http://127.0.0.1:8000/api/health', 'http://painel/', 'http://loja:3000/'])

    def test_ensaio_reprova_e_limpa_se_api_painel_ou_loja_nao_responde(self):
        for url in ('http://127.0.0.1:8000/api/health', 'http://painel/', 'http://loja:3000/'):
            with self.subTest(url):
                self.conferir_isolamento(self.ensaio(url))

    def git_do_main(self, *args, **_):
        return mock.Mock(returncode=0, stdout={'rev-parse': A, 'rev-list': A, 'diff': 'apps/api/a.ts\0'}.get(args[0], ''))

    def test_aprovacao_e_ci_do_main_sao_exigidos_ao_conferir(self):
        exigir = mock.Mock(side_effect=[None, Recusado('O CI do main não está verde')])
        with mock.patch.multiple(rv, versao_no_ar=lambda: 'b' * 40, git=self.git_do_main, avisar=mock.Mock(), exigir_aprovacao=exigir):
            self.assertEqual(rv.conferir(A), ('api',))
            with self.assertRaisesRegex(Recusado, 'CI do main'):
                rv.conferir(A)
        self.assertEqual(exigir.call_args_list, [mock.call(A, [A])] * 2)

    def test_segredo_e_dado_do_banco_nao_saem_da_vps(self):
        comando = ['docker', 'run', '-e', 'DATABASE_URL=postgresql://ensaio:SENHA@banco/ensaio']
        for erro in (
            subprocess.TimeoutExpired(comando, 300, stderr=b'CLIENTE'),
            subprocess.CalledProcessError(1, comando, stderr='CLIENTE'),
            ValueError('linha inesperada: CLIENTE'),
        ):
            with self.subTest(erro), tempfile.TemporaryDirectory() as p:
                with (
                    mock.patch.object(rv, 'AQUI', pathlib.Path(p)),
                    mock.patch.object(rv, 'executar', side_effect=erro),
                    mock.patch.object(rv, 'conferir_chave', create=True),
                    mock.patch.object(rv.signal, 'signal'),
                    mock.patch.dict(rv.os.environ, {'SSH_ORIGINAL_COMMAND': f'publicar {A}'}),
                    contextlib.redirect_stdout(io.StringIO()) as tela,
                ):
                    self.assertEqual(rv.principal(), 1)
                registro = (pathlib.Path(p) / 'publicacoes.log').read_text()
                self.assertNotIn('SENHA', tela.getvalue() + registro)
                self.assertNotIn('CLIENTE', tela.getvalue())
                self.assertIn('CLIENTE', registro)

    def test_segredo_erro_da_copia_do_banco_fica_na_vps(self):
        with tempfile.TemporaryDirectory() as p:
            programa = (
                'import sys, pathlib; sys.path.insert(0, sys.argv[1]); import receber_versao as rv\n'
                'rv.AQUI = pathlib.Path(sys.argv[2])\n'
                "rv.banco = lambda *a: ('sh', '-c', 'echo CLIENTE >&2; exit 1')\n"
                "try: rv.copiar_banco(rv.AQUI / 'c.gz')\n"
                'except rv.Recusado as e: print(e)\n'
            )
            r = subprocess.run([sys.executable, '-B', '-c', programa, str(pathlib.Path(rv.__file__).parent), p], capture_output=True, text=True)
            self.assertIn('banco falhou', r.stdout)
            self.assertNotIn('CLIENTE', r.stdout + r.stderr)
            self.assertIn('CLIENTE', (pathlib.Path(p) / 'publicacoes.log').read_text())

    def test_chave_de_publicacao_so_roda_o_recebedor(self):
        chave = 'ssh-ed25519 AAAAchave'
        with tempfile.TemporaryDirectory() as p:
            aqui = pathlib.Path(p)
            certa = f'restrict,command="{aqui}/receber_versao.py" {chave} cd'
            (aqui / 'chave.pub').write_text(f'{chave} cd\n')
            lista = aqui / 'authorized_keys'
            with mock.patch.multiple(rv, AQUI=aqui, CHAVES=lista, create=True):
                lista.write_text(f'ssh-ed25519 AAAAoutra pessoa\n{certa}\n')
                rv.conferir_chave()
                for ruim in ('', f'{chave} cd', f'{certa}\n{chave} de novo', f'command="{aqui}/receber_versao.py" {chave}',
                             f'restrict,pty,command="{aqui}/receber_versao.py" {chave}', f'restrict,command="bash" {chave}'):
                    with self.subTest(ruim), self.assertRaises(Recusado):
                        lista.write_text(ruim + '\n')
                        rv.conferir_chave()

    def test_chave_frouxa_impede_qualquer_comando(self):
        for acao in ('conferir', 'publicar'):
            passos = {n: mock.Mock(return_value=()) for n in ('conferir', 'executar')}
            with (
                self.subTest(acao),
                mock.patch.multiple(rv, avisar=mock.Mock(), **passos),
                mock.patch.object(rv, 'conferir_chave', side_effect=Recusado('chave'), create=True),
                mock.patch.object(rv.signal, 'signal'),
                mock.patch.object(rv, 'open', mock.mock_open(), create=True),
                mock.patch.object(rv.fcntl, 'flock'),
                mock.patch.dict(rv.os.environ, {'SSH_ORIGINAL_COMMAND': f'{acao} {A}'}),
                contextlib.redirect_stdout(io.StringIO()),
            ):
                self.assertEqual(rv.principal(), 1)
                self.assertFalse(passos['conferir'].called or passos['executar'].called)

    def test_confere_a_autorizacao_de_novo_depois_do_ensaio(self):
        for segunda, publica in ((('api',), True), ((), False), (Recusado('sem etiqueta'), False)):
            with self.subTest(segunda), tempfile.TemporaryDirectory() as p:
                (pathlib.Path(p) / 'modo').write_text('real')
                trocas = {n: mock.Mock() for n in ('receber', 'copiar_banco', 'ensaiar', 'publicar', 'rodar')}
                with mock.patch.multiple(rv, AQUI=pathlib.Path(p), conferir=mock.Mock(side_effect=[('api',), segunda]), **trocas):
                    try:
                        rv.executar(A)
                    except Recusado:
                        self.assertFalse(publica)
                trocas['ensaiar'].assert_called_once()
                self.assertEqual(trocas['publicar'].called, publica)

    modo = 'real'
    migracao_presa = False

    def trocar(self, falhar_em, abrir=open, falhas=99, subidas=None, reserva_presa=0, renomear_falha=False):
        """Roda a troca com o docker simulado e devolve as etiquetas latest no fim."""
        latest, erros = {}, []

        def docker(*cmd, **_):
            if cmd[:2] == ('docker', 'tag') and cmd[3].endswith(':latest'):
                if cmd[2].startswith(falhar_em) and len(erros) < falhas:
                    erros.append(cmd)
                    raise subprocess.CalledProcessError(1, cmd)
                latest[cmd[3]] = cmd[2]
            return mock.Mock(returncode=0, stdout='preso' if self.migracao_presa and cmd[:2] == ('docker', 'ps') else '', stderr='')

        with tempfile.TemporaryDirectory() as p:
            raiz = pathlib.Path(p)
            for d in ('backups', 'logs', 'cd'):
                (raiz / d).mkdir()
            (raiz / 'cd/no-ar').write_text('antiga')
            (raiz / 'cd/modo').write_text(self.modo)
            (raiz / 'c.gz').write_bytes(b'x')
            espaco = []
            passos = iter(subidas or [None])

            def subir_versao():
                espaco.append((raiz / 'reserva').exists())
                erro = next(passos, None)
                if erro:
                    raise erro

            subir = mock.Mock(side_effect=subir_versao)
            presa = iter([OSError(5, 'Input/output error')] * reserva_presa)
            apagar, renomear = pathlib.Path.unlink, pathlib.Path.replace

            def apagar_simulado(caminho, *a, **k):
                erro = next(presa, None) if caminho.name == 'reserva' else None
                if erro:
                    raise erro
                apagar(caminho, *a, **k)

            def renomear_simulado(caminho, destino):
                if renomear_falha and caminho.name == 'no-ar.novo':
                    raise OSError(28, 'No space left on device')
                return renomear(caminho, destino)

            with (
                mock.patch.multiple(rv, INSTANCIA=raiz, AQUI=raiz / 'cd', rodar=docker, imagem_atual=lambda _: 'id', subir_versao=subir, RESERVA=4096),
                mock.patch.object(rv.subprocess, 'run'),
                mock.patch.object(rv.signal, 'signal'),
                mock.patch.object(rv, 'open', abrir, create=True),
                mock.patch.object(rv.time, 'sleep'),
                mock.patch.object(pathlib.Path, 'unlink', apagar_simulado),
                mock.patch.object(pathlib.Path, 'replace', renomear_simulado),
                self.assertRaises(Recusado) as recusa,
            ):
                rv.publicar(A, raiz / 'c.gz', rv.SERVICOS)
            self.assertEqual((raiz / 'cd/no-ar').read_text(), 'antiga')
            self.assertTrue(subir.called)
            # Só a subida da versão nova acontece com a reserva ainda guardada.
            da_volta = espaco[1:] if renomear_falha else espaco
            self.assertTrue(da_volta)
            self.assertEqual(any(da_volta), reserva_presa >= 3, 'a volta precisa liberar a reserva antes de subir')
            self.motivo = str(recusa.exception)
        return latest

    ANTERIORES = {f'b2b-svassistec-{s}:latest': f'b2b-svassistec-{s}:antes-cd' for s in rv.SERVICOS}

    def test_falha_no_meio_da_troca_devolve_todas_as_etiquetas(self):
        self.assertEqual(self.trocar('b2b-cd-painel'), self.ANTERIORES)

    def test_volta_insiste_quando_o_disco_enche_no_meio_dela(self):
        # Uma falha na troca (painel novo) e duas na volta (painel anterior): as outras voltam e ela também.
        self.assertEqual(self.trocar(('b2b-cd-painel', 'b2b-svassistec-painel'), falhas=3), self.ANTERIORES)
        self.assertIn('Versão anterior no ar', self.motivo)

    def test_volta_segue_com_os_outros_e_avisa_quando_um_nao_volta(self):
        latest = self.trocar(('b2b-cd-painel', 'b2b-svassistec-painel'))
        for s in ('api', 'loja'):
            self.assertEqual(latest[f'b2b-svassistec-{s}:latest'], f'b2b-svassistec-{s}:antes-cd')
        self.assertIn('VOLTA INCOMPLETA', self.motivo)
        self.assertIn('painel', self.motivo)

    def test_volta_avisa_se_a_migracao_continua_rodando(self):
        self.migracao_presa = True
        self.trocar('b2b-cd-painel')
        self.assertIn('VOLTA INCOMPLETA', self.motivo)
        self.assertIn('migração', self.motivo)

    def test_modo_ensaio_ligado_no_meio_impede_a_troca(self):
        with tempfile.TemporaryDirectory() as p:
            raiz = pathlib.Path(p)
            for d in ('backups', 'logs', 'cd'):
                (raiz / d).mkdir()
            (raiz / 'cd/modo').write_text('ensaio')
            (raiz / 'c.gz').write_bytes(b'x')
            docker = mock.Mock()
            with (
                mock.patch.multiple(rv, INSTANCIA=raiz, AQUI=raiz / 'cd', rodar=docker, avisar=mock.Mock(), saida=lambda *a, **k: 'id', subir_versao=mock.Mock()),
                mock.patch.object(rv.subprocess, 'run'),
                self.assertRaises(Recusado),
            ):
                rv.publicar(A, raiz / 'c.gz', rv.SERVICOS)
            docker.assert_not_called()

    def test_disco_sem_espaco_para_a_reserva_nao_comeca_a_troca(self):
        with mock.patch.object(rv.os, 'posix_fallocate', side_effect=OSError(28, 'No space left on device')), self.assertRaises(OSError):
            self.trocar('nada')

    def test_volta_limpeza_travada_nao_esconde_o_que_falhou(self):
        def travado(*cmd, **_):
            raise subprocess.TimeoutExpired(cmd, 180)

        with tempfile.TemporaryDirectory() as p:
            (pathlib.Path(p) / 'modo').write_text('real')
            passos = {n: mock.Mock() for n in ('receber', 'copiar_banco', 'ensaiar')}
            falha = mock.Mock(side_effect=Recusado('VOLTA INCOMPLETA: api'))
            with (
                mock.patch.multiple(rv, AQUI=pathlib.Path(p), avisar=mock.Mock(), conferir=lambda _: ('api',), publicar=falha, rodar=travado, **passos),
                self.assertRaisesRegex(Recusado, 'VOLTA INCOMPLETA: api'),
            ):
                rv.executar(A)

    def test_ensaio_limpeza_travada_nao_esconde_o_que_falhou(self):
        falhou = []

        def docker(*cmd, **_):
            if rv.MIGRAR in cmd:
                falhou.append(cmd)
                return mock.Mock(returncode=1, stdout='', stderr='')
            if falhou:
                raise subprocess.TimeoutExpired(cmd, 180)
            return mock.Mock(returncode=0, stdout='', stderr='')

        with tempfile.TemporaryDirectory() as p:
            copia = pathlib.Path(p) / 'c.gz'
            copia.write_bytes(gzip.compress(b'select 1;'))
            with (
                mock.patch.multiple(rv, rodar=docker, avisar=mock.Mock(), imagem_atual=lambda _: 'id', ambiente=lambda: {}),
                mock.patch.object(rv.subprocess, 'run', return_value=mock.Mock(returncode=0)),
                self.assertRaisesRegex(Recusado, 'Ensaio reprovado'),
            ):
                rv.ensaiar(A, copia, rv.SERVICOS)

    def test_volta_insiste_para_liberar_a_reserva(self):
        self.assertEqual(self.trocar('b2b-cd-painel', reserva_presa=2), self.ANTERIORES)
        self.assertIn('Versão anterior no ar', self.motivo)

    def test_volta_avisa_se_a_reserva_nao_sai_e_segue_com_o_resto(self):
        self.assertEqual(self.trocar('b2b-cd-painel', reserva_presa=99), self.ANTERIORES)
        self.assertIn('VOLTA INCOMPLETA', self.motivo)
        self.assertIn('reserva', self.motivo)

    def test_volta_mesmo_depois_de_a_versao_nova_subir(self):
        self.assertEqual(self.trocar('nada', renomear_falha=True), self.ANTERIORES)
        self.assertIn('Versão anterior no ar', self.motivo)

    def test_volta_tenta_subir_de_novo(self):
        self.trocar('b2b-cd-painel', subidas=[Recusado('não respondeu'), None])
        self.assertIn('Versão anterior no ar', self.motivo)

    def test_disco_cheio_no_registro_nao_impede_a_volta(self):
        def abrir(caminho, *a, **k):
            if str(caminho).endswith('publicacoes.log'):
                raise OSError(28, 'No space left on device')
            return open(caminho, *a, **k)

        self.assertEqual(self.trocar('b2b-cd-painel', abrir), self.ANTERIORES)


if __name__ == '__main__':
    unittest.main()

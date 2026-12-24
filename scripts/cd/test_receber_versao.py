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

    def test_segredo_e_dado_do_banco_nao_saem_da_vps(self):
        comando = ['docker', 'run', '-e', 'DATABASE_URL=postgresql://ensaio:SENHA@banco/ensaio']
        for erro in (subprocess.TimeoutExpired(comando, 300, stderr=b'CLIENTE'), subprocess.CalledProcessError(1, comando, stderr='CLIENTE')):
            with self.subTest(erro), tempfile.TemporaryDirectory() as p:
                with (
                    mock.patch.object(rv, 'AQUI', pathlib.Path(p)),
                    mock.patch.object(rv, 'executar', side_effect=erro),
                    mock.patch.object(rv.signal, 'signal'),
                    mock.patch.dict(rv.os.environ, {'SSH_ORIGINAL_COMMAND': f'publicar {A}'}),
                    contextlib.redirect_stdout(io.StringIO()) as tela,
                ):
                    self.assertEqual(rv.principal(), 1)
                registro = (pathlib.Path(p) / 'publicacoes.log').read_text()
                self.assertNotIn('SENHA', tela.getvalue() + registro)
                self.assertNotIn('CLIENTE', tela.getvalue())
                self.assertIn('CLIENTE', registro)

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

    def trocar(self, falhar_em, abrir=open):
        """Roda a troca com o docker simulado e devolve as etiquetas latest no fim."""
        latest = {}

        def docker(*cmd, **_):
            if cmd[:2] == ('docker', 'tag') and cmd[3].endswith(':latest'):
                if cmd[2].startswith(falhar_em):
                    raise subprocess.CalledProcessError(1, cmd)
                latest[cmd[3]] = cmd[2]

        with tempfile.TemporaryDirectory() as p:
            raiz = pathlib.Path(p)
            for d in ('backups', 'logs', 'cd'):
                (raiz / d).mkdir()
            (raiz / 'cd/no-ar').write_text('antiga')
            (raiz / 'c.gz').write_bytes(b'x')
            subir = mock.Mock()
            with (
                mock.patch.multiple(rv, INSTANCIA=raiz, AQUI=raiz / 'cd', rodar=docker, saida=lambda *a, **k: 'id', subir_versao=subir),
                mock.patch.object(rv.subprocess, 'run'),
                mock.patch.object(rv.signal, 'signal'),
                mock.patch.object(rv, 'open', abrir, create=True),
                self.assertRaises(Recusado),
            ):
                rv.publicar(A, raiz / 'c.gz', rv.SERVICOS)
            self.assertEqual((raiz / 'cd/no-ar').read_text(), 'antiga')
            subir.assert_called_once()
        return latest

    ANTERIORES = {f'b2b-svassistec-{s}:latest': f'b2b-svassistec-{s}:antes-cd' for s in rv.SERVICOS}

    def test_falha_no_meio_da_troca_devolve_todas_as_etiquetas(self):
        self.assertEqual(self.trocar('b2b-cd-painel'), self.ANTERIORES)

    def test_disco_cheio_no_registro_nao_impede_a_volta(self):
        def abrir(caminho, *a, **k):
            if str(caminho).endswith('publicacoes.log'):
                raise OSError(28, 'No space left on device')
            return open(caminho, *a, **k)

        self.assertEqual(self.trocar('b2b-cd-painel', abrir), self.ANTERIORES)


if __name__ == '__main__':
    unittest.main()

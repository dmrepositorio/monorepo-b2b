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
        self.assertEqual(interpretar('versao'), ('versao', None))
        self.assertEqual(interpretar(f'publicar {A}'), ('publicar', A))
        for ruim in (None, '', 'bash', f'publicar {A}; id', f'publicar {A}\nid', f'publicar {A}\n', 'publicar ../x', f'publicar {"A" * 40}'):
            with self.subTest(ruim), self.assertRaises(Recusado):
                interpretar(ruim)

    def test_aceita_so_as_tres_imagens(self):
        with tempfile.TemporaryDirectory() as p:
            conferir_pacote(pacote(p, CERTAS, CERTAS), A)
            for tags, indice in (
                (CERTAS[:2], None),
                (CERTAS + ['postgres:16-alpine'], None),
                (CERTAS, CERTAS + ['postgres:16-alpine']),
                ([f'b2b-cd-api:{"b" * 40}', *CERTAS[1:]], None),
            ):
                with self.subTest(tags=tags, indice=indice), self.assertRaises(Recusado):
                    conferir_pacote(pacote(p, tags, indice), A)

    def test_falha_no_meio_da_troca_devolve_todas_as_etiquetas(self):
        latest = {}

        def docker(*cmd, **_):
            if cmd[:2] == ('docker', 'tag') and cmd[3].endswith(':latest'):
                if cmd[2].startswith('b2b-cd-painel'):
                    raise subprocess.CalledProcessError(1, cmd)
                latest[cmd[3]] = cmd[2]

        with tempfile.TemporaryDirectory() as p:
            raiz = pathlib.Path(p)
            for d in ('backups', 'logs', 'cd'):
                (raiz / d).mkdir()
            (raiz / 'cd/no-ar').write_text('antiga')
            (raiz / 'c.gz').write_bytes(b'x')
            with (
                mock.patch.multiple(rv, INSTANCIA=raiz, AQUI=raiz / 'cd', rodar=docker, saida=lambda *a, **k: 'id', subir_versao=mock.DEFAULT),
                mock.patch.object(rv.subprocess, 'run'),
                self.assertRaises(Recusado),
            ):
                rv.publicar(A, raiz / 'c.gz')
            self.assertEqual((raiz / 'cd/no-ar').read_text(), 'antiga')
        self.assertEqual(latest, {f'b2b-svassistec-{s}:latest': f'b2b-svassistec-{s}:antes-cd' for s in rv.SERVICOS})


if __name__ == '__main__':
    unittest.main()

import io
import json
import pathlib
import sys
import tarfile
import tempfile
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).parent))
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


if __name__ == '__main__':
    unittest.main()

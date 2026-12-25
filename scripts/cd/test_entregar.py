import contextlib
import io
import pathlib
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import entregar  # noqa: E402
from autorizacao import Recusado  # noqa: E402

A = 'a' * 40


class Entrega(unittest.TestCase):
    def setUp(self):
        tela = contextlib.redirect_stdout(io.StringIO())
        self.tela = tela.__enter__()
        self.addCleanup(tela.__exit__, None, None, None)

    def test_entrega_so_o_que_a_vps_pediu_e_apaga_no_fim(self):
        for falha in (None, 'gerar', 'enviar'):
            passos = mock.Mock()
            if falha:
                getattr(passos, falha).side_effect = Recusado('x')
            with self.subTest(falha), mock.patch.multiple(
                entregar, git=lambda *a: A + '\n', perguntar=lambda c: ['painel'], gerar=passos.gerar, enviar=passos.enviar, apagar=passos.apagar
            ):
                self.assertEqual(entregar.principal(['publicar']), 1 if falha else 0)
                passos.gerar.assert_called_once_with(A, ['painel'])
                self.assertEqual(passos.enviar.called, falha != 'gerar')
                passos.apagar.assert_called_once_with(A, ['painel'])

    def test_entrega_nada_se_a_vps_recusa_ou_nao_ha_mudanca(self):
        for resposta, codigo in ((mock.Mock(returncode=1, stdout='RECUSADO: falta QA'), 1), (mock.Mock(returncode=0, stdout='ok\nIMAGENS:\n'), 0),
                                 (mock.Mock(returncode=0, stdout='IMAGENS: banco\n'), 1), (mock.Mock(returncode=255, stdout=''), 1)):
            gerar = mock.Mock()
            with self.subTest(resposta.stdout), mock.patch.multiple(entregar, git=lambda *a: A, gerar=gerar), mock.patch.object(
                entregar.subprocess, 'run', return_value=resposta
            ), mock.patch.object(entregar.time, 'sleep'):
                self.assertEqual(entregar.principal(['publicar']), codigo)
                gerar.assert_not_called()

    def test_entrega_espera_o_github_mostrar_o_merge(self):
        respostas = [mock.Mock(returncode=1, stdout='sem PR'), mock.Mock(returncode=0, stdout='IMAGENS: api loja\n')]
        with mock.patch.object(entregar.subprocess, 'run', side_effect=respostas), mock.patch.object(entregar.time, 'sleep'):
            self.assertEqual(entregar.perguntar(A), ['api', 'loja'])

    def test_entrega_gera_do_commit_exato_sem_mostrar_a_chave(self):
        with tempfile.TemporaryDirectory() as p:
            raiz = pathlib.Path(p)
            (raiz / 'producao.env').write_text('API_KEY=SEGREDO\nDOMINIO=loja.exemplo\n')
            for args in (('init', '-q'), ('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'x')):
                subprocess.run(['git', '-C', p, *args], check=True)
            (raiz / 'fora-do-commit').write_text('x')
            commit = subprocess.run(['git', '-C', p, 'rev-parse', 'HEAD'], check=True, capture_output=True, text=True).stdout.strip()
            comandos = []

            abrir = subprocess.Popen

            def docker(cmd, *args, cwd=None, env=None, **k):
                if isinstance(cmd, str):
                    return abrir(cmd, *args, cwd=cwd, env=env, **k)
                comandos.append((cmd, env['VITE_API_KEY'], [f.name for f in pathlib.Path(cwd).iterdir()]))
                return mock.Mock(wait=lambda: 'painel' in cmd[4])

            with mock.patch.multiple(entregar, REPO=raiz, CONFIG=raiz), mock.patch.object(entregar.subprocess, 'Popen', docker):
                with self.assertRaisesRegex(Recusado, 'painel'):
                    entregar.gerar(commit, ['api', 'painel'])
            self.assertEqual([c[0][4] for c in comandos], [f'b2b-cd-api:{commit}', f'b2b-cd-painel:{commit}'])
            for cmd, chave, arquivos in comandos:
                self.assertEqual((chave, arquivos), ('SEGREDO', []))
                self.assertNotIn('SEGREDO', ' '.join(cmd))

    def test_entrega_cortada_no_meio_e_falha(self):
        for gerou, vps in ((1, 0), (0, 1), (0, 0)):
            processo = mock.Mock(wait=lambda gerou=gerou: gerou)
            with self.subTest(gerou=gerou, vps=vps), mock.patch.object(entregar.subprocess, 'Popen', return_value=processo), mock.patch.object(
                entregar.subprocess, 'run', return_value=mock.Mock(returncode=vps, stdout='saída')
            ):
                if gerou or vps:
                    with self.assertRaises(Recusado):
                        entregar.enviar(A, ['api'])
                else:
                    entregar.enviar(A, ['api'])


if __name__ == '__main__':
    unittest.main()

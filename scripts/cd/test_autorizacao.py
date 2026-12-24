import io
import pathlib
import sys
import unittest
import zipfile
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import autorizacao  # noqa: E402
from autorizacao import DONO, REPOSITORIO, SERVICOS, ci_verde, imagens_afetadas, parecer, pendencias  # noqa: E402

A, B = 'a' * 40, 'b' * 40
PR = {'number': 7, 'head': {'sha': A, 'ref': 'feat/x'}}


def dito(corpo, login=DONO, editado='1'):
    return {'body': corpo, 'user': {'login': login}, 'created_at': '1', 'updated_at': editado}


def rodada(numero, conclusao, ramo='feat/x', tentativa=1, repo=REPOSITORIO, sha=A, quando=None):
    return {'head_sha': sha, 'run_started_at': quando or f'{numero + 9}:0{tentativa}', 'run_number': numero, 'run_attempt': tentativa, 'status': 'completed' if conclusao else 'in_progress',
            'conclusion': conclusao, 'head_branch': ramo, 'head_repository': {'full_name': repo}}


VERDE = [rodada(1, 'success')]
SIM, NAO = dito(f'QA: APROVADO {A}\n\nok'), dito(f'QA: REPROVADO {A}')


class Autorizacao(unittest.TestCase):
    def test_libera_com_ci_e_qa_na_versao_exata(self):
        self.assertEqual(pendencias(B, PR, VERDE, [SIM]), [])

    def test_aprovacao_que_nao_vale(self):
        for c in (
            dito(f'QA: APROVADO {B}'),
            dito(f'QA: APROVADO {A}', 'outro'),
            dito(f'QA: APROVADO {A}', editado='2'),
            dito(f'> QA: APROVADO {A}'),
            dito(f'Exemplo:\n```\nQA: APROVADO {A}\n```'),
            dito('QA: APROVADO'),
        ):
            with self.subTest(c['body']):
                self.assertEqual(len(pendencias(B, PR, VERDE, [c])), 1)

    def test_vale_o_ultimo_parecer(self):
        self.assertEqual(parecer([SIM, NAO], A), 'REPROVADO')
        self.assertEqual(parecer([NAO, SIM], A), 'APROVADO')

    def test_editar_a_reprovacao_nao_devolve_a_aprovacao(self):
        for corpo in (f'QA: REPROVADO {A}\n\ntexto corrigido', f'QA: BLOQUEADO {A}', f'QA: APROVADO {A}'):
            with self.subTest(corpo):
                self.assertNotEqual(parecer([SIM, dito(corpo, editado='2')], A), 'APROVADO')
                self.assertEqual(len(pendencias(B, PR, VERDE, [SIM, dito(corpo, editado='2')])), 1)

    def test_ci_vale_o_mais_recente_do_proprio_ramo(self):
        self.assertTrue(ci_verde([rodada(1, 'failure'), rodada(2, 'success')], A, 'feat/x'))
        for ruins in (
            [],
            [rodada(1, 'success'), rodada(2, 'failure')],
            [rodada(1, 'success'), rodada(2, None)],
            [rodada(1, 'success'), rodada(1, 'failure', tentativa=2)],
            [rodada(1, 'success', ramo='outro')],
            [rodada(1, 'success', repo='outro/copia')],
            [rodada(1, 'success', sha=B)],
        ):
            with self.subTest(ruins):
                self.assertFalse(ci_verde(ruins, A, 'feat/x'))

    def test_ci_antigo_repetido_depois_e_que_vale(self):
        antigo = [rodada(2, 'success', quando='10:00'), rodada(1, 'failure', tentativa=2, quando='11:00')]
        self.assertFalse(ci_verde(antigo, A, 'feat/x'))
        antigo[1].update(status='in_progress', conclusion=None)
        self.assertFalse(ci_verde(antigo, A, 'feat/x'))

    def test_ci_le_todas_as_paginas(self):
        runs = [rodada(n, 'success', quando=f'{n:04}') for n in range(1, 101)] + [rodada(1, 'failure', tentativa=2, quando='9999')]

        def ler(caminho):
            pagina = int(caminho.rsplit('page=', 1)[1]) if '&page=' in caminho else 1
            return {'workflow_runs': runs[(pagina - 1) * 100:pagina * 100]}

        with mock.patch.object(autorizacao, 'github', ler):
            self.assertFalse(ci_verde(autorizacao.execucoes_do_ci(A, 'pull_request'), A, 'feat/x'))

    def test_ci_do_main_precisa_estar_verde_na_propria_versao(self):
        def main(*r, **k):
            return [rodada(*r, ramo='main', sha=B, **k)]

        for runs, passa in ((main(1, 'success'), True), (main(1, 'failure'), False), (main(1, None), False), ([], False),
                            ([rodada(1, 'success', ramo='main')], False)):
            pedidos = []

            def do_ci(sha, evento, runs=runs, pedidos=pedidos):
                pedidos.append((sha, evento))
                return runs

            with self.subTest(runs), mock.patch.multiple(autorizacao, execucoes_do_ci=do_ci, conferir_commit=lambda _: []):
                if passa:
                    autorizacao.exigir_aprovacao(B, [B])
                else:
                    with self.assertRaisesRegex(autorizacao.Recusado, 'CI do main'):
                        autorizacao.exigir_aprovacao(B, [B])
                self.assertEqual(pedidos, [(B, 'push')])

    def test_aprovacao_exigida_de_cada_mudanca_ainda_nao_publicada(self):
        faltas = {A: ['PR 7: QA não avaliou'], B: []}
        with mock.patch.multiple(autorizacao, execucoes_do_ci=lambda *_: [rodada(1, 'success', ramo='main', sha=B)], conferir_commit=faltas.get):
            autorizacao.exigir_aprovacao(B, [B])
            with self.assertRaisesRegex(autorizacao.Recusado, 'PR 7'):
                autorizacao.exigir_aprovacao(B, [B, A])

    def impressao(self, rodadas, anexos, texto='f' * 64):
        zipado = io.BytesIO()
        with zipfile.ZipFile(zipado, 'w') as z:
            z.writestr('impressao.txt', texto + '\n')
        pedidos = []

        def ler(caminho):
            pedidos.append(caminho)
            return {'workflow_runs': rodadas} if 'cd.yml/runs' in caminho else {'artifacts': anexos}

        with mock.patch.multiple(autorizacao, github=ler, github_bruto=lambda c: pedidos.append(c) or zipado.getvalue()):
            return autorizacao.impressao_do_cd(A), pedidos

    def test_impressao_vem_so_da_execucao_do_cd_desta_versao(self):
        valor, pedidos = self.impressao([{'id': 5}], [{'id': 8}, {'id': 9}])
        self.assertEqual(valor, 'f' * 64)
        self.assertEqual(pedidos, [
            f'actions/workflows/cd.yml/runs?head_sha={A}&event=workflow_run&status=in_progress',
            f'actions/runs/5/artifacts?name=impressao-{A}',
            'actions/artifacts/9/zip',
        ])

    def test_impressao_ausente_ou_invalida_e_recusada(self):
        for caso in (([], []), ([{'id': 5}], []), ([{'id': 5}], [{'id': 9}], 'qualquer coisa')):
            with self.subTest(caso), self.assertRaises(autorizacao.Recusado):
                self.impressao(*caso)

    def test_le_todas_as_paginas(self):
        paginas = {'1': [0] * 100, '2': [1]}
        with mock.patch.object(autorizacao, 'github', lambda c: paginas[c.rsplit('=', 1)[1]]):
            self.assertEqual(len(autorizacao.lista_completa('issues/7/comments')), 101)

    def test_commit_sem_pr(self):
        self.assertEqual(len(pendencias(B, None, [], [])), 1)

    def test_so_as_imagens_que_mudaram(self):
        for arquivos, esperado in (
            (['apps/web/src/a.tsx'], ('painel',)),
            (['apps/api/src/a.ts', 'apps/front/src/b.tsx'], ('api', 'loja')),
            (['docs/a.md', 'scripts/cd/x.py', '.github/workflows/cd.yml'], ()),
            (['Dockerfile.web'], ('painel',)),
            (['pnpm-lock.yaml'], SERVICOS),
            (['apps/web/package.json'], SERVICOS),
            (['pasta-nova/a.ts'], SERVICOS),
        ):
            with self.subTest(arquivos):
                self.assertEqual(imagens_afetadas(arquivos), esperado)


if __name__ == '__main__':
    unittest.main()

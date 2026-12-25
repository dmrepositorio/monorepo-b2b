import pathlib
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import autorizacao  # noqa: E402
import fila  # noqa: E402
from autorizacao import DONO, REPOSITORIO, Recusado  # noqa: E402

A, B, M, NOVO = 'a' * 40, 'b' * 40, 'c' * 40, 'd' * 40


def evento(tipo, quando='11:00', quem=DONO):
    return {'event': tipo, 'label': {'name': 'fila'}, 'created_at': quando, 'actor': {'login': quem}}


def envio(sha, quando):
    return {'after': sha, 'timestamp': quando}


class GitHub:
    """GitHub de mentira: um PR (A) na frente do main (M), com CI e QA em ordem."""

    def __init__(self):
        self.cabeca, self.atras, self.conflito = A, 0, False
        self.draft = False
        self.mensagem = f'Merge\n\nPela fila: {A}'
        self.arvores = {}
        self.commits = {A: ([M], 'pessoa'), B: ([A, M], 'web-flow'), NOVO: ([A], 'pessoa')}
        self.envios = [envio(A, '10:00')]
        self.ci = {A: ('completed', 'success')}
        self.qa = {A: 'APROVADO'}
        self.escritas = []
        self.historico = [evento('labeled')]

    def ler(self, caminho, *_):
        if caminho.endswith('/pulls'):
            do_main = {'merged_at': '1', 'merge_commit_sha': M, 'base': {'ref': 'main'}}
            return [do_main] if M in caminho else [{**do_main, 'merge_commit_sha': B, 'base': {'ref': 'outro'}}]
        if caminho == 'commits/main':
            return {'sha': B, 'commit': {'message': self.mensagem}}
        if caminho.startswith('commits/'):
            pais, quem = self.commits[caminho.split('/')[1]]
            return {'parents': [{'sha': p} for p in pais], 'committer': {'login': quem},
                    'commit': {'verification': {'verified': True}, 'message': self.mensagem,
                               'tree': {'sha': self.arvores.get(caminho.split('/')[1], 'igual')}}}
        if caminho.startswith('compare/main...'):
            return {'behind_by': self.atras}
        if caminho.startswith('activity?'):
            return self.envios
        if caminho.endswith('/timeline'):
            return self.historico
        if '/comments' in caminho:
            return [{'body': f'QA: {p} {s}', 'user': {'login': DONO}, 'created_at': '1', 'updated_at': '1'} for s, p in self.qa.items()]
        return {'draft': self.draft, 'base': {'ref': 'main'},
                'head': {'sha': self.cabeca, 'ref': 'feat/x', 'repo': {'full_name': REPOSITORIO}}}

    def execucoes(self, sha):
        if sha not in self.ci:
            return []
        status, conclusao = self.ci[sha]
        return [{'head_sha': sha, 'head_branch': 'feat/x', 'head_repository': {'full_name': REPOSITORIO}, 'run_number': 1, 'run_started_at': '10:30',
                 'run_attempt': 1, 'status': status, 'conclusion': conclusao}]

    def escrever(self, caminho, *opcoes):
        if caminho.endswith('update-branch') and self.conflito:
            raise Recusado('merge conflict between base and head (HTTP 422)')
        self.escritas.append((caminho, *opcoes))
        return b'{}'


class FilaDeMerge(unittest.TestCase):
    def setUp(self):
        self.gh = GitHub()
        leitura = {'github': self.gh.ler, 'lista_completa': self.gh.ler, 'execucoes_do_ci': self.gh.execucoes}
        for p in (mock.patch.multiple(autorizacao, **leitura),
                  mock.patch.multiple(fila, **leitura, github_bruto=self.gh.escrever, avisar=mock.Mock())):
            p.start()
            self.addCleanup(p.stop)
        self.qa = mock.Mock()

    def passo(self, quem=DONO):
        return fila.avancar(7, '11:00', quem, self.qa)

    def chega(self, sha, quando='12:00'):
        self.gh.cabeca = sha
        self.gh.envios.insert(0, envio(sha, quando))

    def recusa(self, trecho, **k):
        with self.assertRaisesRegex(fila.ForaDaFila, trecho):
            self.passo(**k)
        self.assertFalse([e for e in self.gh.escritas if e[0].endswith('/merge')])

    def fila_sem_entrega(self):
        f = fila.Fila('b2b')
        f.entregar_o_main = mock.Mock()
        return f

    def entregas(self, anterior, codigo=0):
        """Duas rodadas com o main em B; devolve os comandos rodados e os comentários."""
        with tempfile.TemporaryDirectory() as p, mock.patch.object(fila, 'ENTREGUE', pathlib.Path(p) / 'entregue'):
            if anterior:
                fila.ENTREGUE.write_text(anterior)
            resposta = mock.Mock(returncode=codigo, stdout='resumo da VPS')
            pr = [{'number': 7, 'merge_commit_sha': B}]
            with mock.patch.object(fila, 'github', lambda c: pr if c.endswith('/pulls') else self.gh.ler(c)), mock.patch.object(
                fila, 'em_ordem', return_value=[]
            ), mock.patch.object(fila.subprocess, 'run', return_value=resposta) as rodar:
                fila.Fila('b2b').rodada()
                fila.Fila('b2b').rodada()
            self.assertEqual(fila.ENTREGUE.read_text().strip(), B)
            return [c.args[0] for c in rodar.call_args_list], [e[-1] for e in self.gh.escritas]

    def test_entrega_o_merge_da_fila_uma_vez_mesmo_depois_de_uma_queda(self):
        comandos, comentarios = self.entregas(M)
        self.assertEqual(comandos, [['b2b', 'publicar']])
        self.assertIn('Entregue à VPS', comentarios[0])

    def test_entrega_que_falha_avisa_no_pr(self):
        comandos, comentarios = self.entregas(M, codigo=1)
        self.assertEqual(len(comandos), 1)
        self.assertIn('a entrega falhou', comentarios[0])
        self.assertIn('resumo da VPS', comentarios[0])

    def test_entrega_espera_o_github_mostrar_o_pr_e_repete_se_nao_conseguiu_avisar(self):
        pr = [{'number': 7, 'merge_commit_sha': B}]
        # Rodadas: o GitHub não mostra o PR; mostra, mas o aviso falha; mostra e avisa; nada mais a fazer.
        mostra = iter([[], pr, pr])
        avisos = mock.Mock(side_effect=[Recusado('fora do ar'), b'{}'])
        with tempfile.TemporaryDirectory() as p, mock.patch.object(fila, 'ENTREGUE', pathlib.Path(p) / 'entregue'):
            fila.ENTREGUE.write_text(M)
            ler = lambda c: next(mostra) if c.endswith('/pulls') else self.gh.ler(c)  # noqa: E731
            with mock.patch.multiple(fila, github=ler, github_bruto=avisos), mock.patch.object(
                fila.subprocess, 'run', return_value=mock.Mock(returncode=0, stdout='ok')
            ) as rodar:
                f = fila.Fila('b2b')
                f.entregar_o_main()
                self.assertEqual((rodar.call_count, fila.ENTREGUE.read_text()), (0, M))
                with self.assertRaises(Recusado):
                    f.entregar_o_main()
                self.assertEqual(fila.ENTREGUE.read_text(), M)
                f.entregar_o_main()
                f.entregar_o_main()
            self.assertEqual((rodar.call_count, avisos.call_count, fila.ENTREGUE.read_text().strip()), (2, 2, B))

    def test_entrega_nada_de_merge_por_fora_nem_na_primeira_vez(self):
        self.assertEqual(self.entregas(None), ([], []))
        self.gh.mensagem = 'Merge pull request #7'
        self.assertEqual(self.entregas(M), ([], []))

    def test_merge_so_da_versao_conferida(self):
        self.assertEqual(self.passo(), 'merge feito')
        self.assertEqual(self.gh.escritas, [('pulls/7/merge', '-X', 'PUT', '-f', f'sha={A}', '-f', 'merge_method=merge',
                                            '-f', f'commit_message=Pela fila: {A}')])

    def test_etiqueta_retirada_ou_reposta_durante_a_conferencia_nao_faz_merge(self):
        for historico in ([evento('labeled'), evento('unlabeled')], [evento('labeled'), evento('unlabeled'), evento('labeled', '11:30')]):
            with self.subTest(historico):
                self.gh.historico = historico
                self.assertIn('etiqueta mudada', self.passo())
                self.assertEqual(self.gh.escritas, [])

    def test_reprovacao_durante_a_conferencia_nao_faz_merge(self):
        with mock.patch.object(fila, 'parecer', side_effect=['APROVADO', 'REPROVADO']):
            self.assertIn('parecer do QA mudado', self.passo())
        self.assertEqual(self.gh.escritas, [])

    def test_atras_do_main_junta_antes(self):
        self.gh.atras = 1
        self.assertEqual(self.passo(), 'juntando com o main')
        self.assertEqual(self.gh.escritas, [('pulls/7/update-branch', '-X', 'PUT', '-f', f'expected_head_sha={A}')])

    def test_conflito_sai_da_fila(self):
        self.gh.atras, self.gh.conflito = 1, True
        self.recusa('Conflito')

    def test_juncao_do_github_continua_autorizada_e_pede_ci_e_qa_novos(self):
        self.chega(B)
        self.assertEqual(self.passo(), 'esperando o CI')
        self.gh.ci[B] = ('completed', 'success')
        self.assertEqual(self.passo(), 'QA pedido')
        self.qa.assert_called_once_with(7, B)
        self.gh.qa[B] = 'APROVADO'
        self.assertEqual(self.passo(), 'merge feito')

    def test_codigo_novo_depois_da_etiqueta_nao_passa(self):
        self.gh.cabeca, self.gh.qa[NOVO], self.gh.ci[NOVO] = NOVO, 'APROVADO', ('completed', 'success')
        self.assertEqual(self.passo(), 'esperando o GitHub registrar a versão')
        self.chega(NOVO)
        self.recusa('depois da etiqueta')

    def test_voltar_a_versao_antiga_ja_testada_nao_passa(self):
        self.gh.envios = [envio(A, '12:00'), envio(NOVO, '10:30'), envio(A, '10:00')]
        self.recusa('depois da etiqueta')

    def test_versao_antiga_devolvida_com_o_historico_atrasado_nao_passa(self):
        # A saiu, NOVO recebeu a etiqueta e A voltou à força. O histórico de envios ainda só mostra o primeiro A.
        for quando in ('10:00', '11:00', '12:00'):
            with self.subTest(quando):
                self.gh.historico = [evento('labeled'), {'event': 'head_ref_force_pushed', 'created_at': quando, 'actor': {'login': DONO}}]
                self.recusa('depois da etiqueta')
                pr = {'number': 7, 'merged_at': '12:40', 'head': {'sha': A, 'ref': 'feat/x'}}
                self.assertEqual(len(autorizacao.falta_da_etiqueta(pr)), 1)

    def test_envio_no_mesmo_segundo_da_etiqueta_nao_vale(self):
        self.gh.envios = [envio(A, '12:00'), envio(NOVO, '11:00'), envio(A, '10:00')]
        self.recusa('depois da etiqueta')

    def test_juncao_falsa_nao_vale_como_do_github(self):
        self.chega(B)
        self.gh.qa[B], self.gh.ci[B] = 'APROVADO', ('completed', 'success')
        for pais, quem in (([A, M], 'pessoa'), ([A, NOVO], 'web-flow'), ([NOVO, M], 'web-flow')):
            with self.subTest(pais=pais, quem=quem):
                self.gh.commits[B] = (pais, quem)
                self.recusa('depois da etiqueta')

    def test_ci_ou_qa_ruim_sai_da_fila(self):
        for ruim in ('REPROVADO', 'BLOQUEADO'):
            self.gh.qa[A] = ruim
            self.recusa(f'QA: {ruim.lower()}')
        self.gh.ci[A] = ('completed', 'failure')
        self.recusa('CI falhou')

    def test_so_o_dono_autoriza_e_rascunho_nao_entra(self):
        self.recusa('precisa ser posta', quem='outro')
        self.gh.draft = True
        self.recusa('PR pronto')

    def test_publicar_exige_a_etiqueta_do_dono_na_versao(self):
        pr = {'number': 7, 'merged_at': '11:40', 'head': {'sha': A, 'ref': 'feat/x'}}
        self.assertEqual(autorizacao.falta_da_etiqueta(pr), [])
        for historico in (
            [],
            [evento('labeled', quem='outro')],
            [evento('labeled'), evento('unlabeled')],
            [evento('labeled', '09:00')],
        ):
            with self.subTest(historico):
                self.gh.historico = historico
                self.assertEqual(len(autorizacao.falta_da_etiqueta(pr)), 1)

    def test_conferencia_da_vps_inclui_a_etiqueta(self):
        pr = {'number': 7, 'merged_at': '11:40', 'merge_commit_sha': B, 'base': {'ref': 'main'}, 'head': {'sha': A, 'ref': 'feat/x'}}
        with mock.patch.object(autorizacao, 'github', lambda c, *o: [pr] if c.endswith('/pulls') else self.gh.ler(c)):
            self.assertEqual(autorizacao.conferir_commit(B), [])
            for mensagem in ('Merge pull request #7', f'Pela fila: {NOVO}'):
                with self.subTest(mensagem):
                    self.gh.mensagem = mensagem
                    self.assertIn('fora da fila', ' '.join(autorizacao.conferir_commit(B)))
            self.gh.mensagem = f'Pela fila: {A}'
            self.gh.arvores = {B: 'outra'}
            self.assertIn('diferente do que o CI testou', ' '.join(autorizacao.conferir_commit(B)))
            self.gh.arvores = {}
            self.gh.historico = []
            self.assertEqual(len(autorizacao.conferir_commit(B)), 1)

    def test_etiqueta_posta_depois_do_merge_nao_autoriza(self):
        for merge, faltas in (('10:30', 1), ('11:00', 1), ('11:01', 0)):
            with self.subTest(merge):
                pr = {'number': 7, 'merged_at': merge, 'head': {'sha': A, 'ref': 'feat/x'}}
                self.assertEqual(len(autorizacao.falta_da_etiqueta(pr)), faltas)

    def test_quem_volta_para_a_fila_ganha_tentativas_novas(self):
        self.gh.qa = {}
        f = self.fila_sem_entrega()
        with mock.patch.object(fila, 'em_ordem', return_value=[('11:00', DONO, 7)]), mock.patch.object(fila.subprocess, 'Popen'), mock.patch.object(fila.subprocess, 'run') as rodar:
            for _ in range(4):
                f.rodada()
        self.assertEqual(rodar.call_count, 3)

    def test_recusa_repetida_do_github_nao_prende_a_fila(self):
        recusa = mock.Mock(side_effect=Recusado('merge bloqueado'))
        f = self.fila_sem_entrega()
        with mock.patch.object(fila, 'em_ordem', return_value=[('11:00', DONO, 7)]), mock.patch.object(fila, 'avancar', recusa):
            f.rodada()
            self.assertEqual(self.gh.escritas, [])
            f.desde[7] -= fila.LIMITE + 1
            f.rodada()
        self.assertEqual(self.gh.escritas[0][0], 'issues/7/labels/fila')

    def test_um_por_vez_e_retirada_com_motivo(self):
        ordem = [('11:00', DONO, 7), ('11:05', DONO, 8)]
        self.gh.qa[A] = 'REPROVADO'
        with mock.patch.object(fila, 'em_ordem', return_value=ordem):
            self.fila_sem_entrega().rodada()
        self.assertEqual([e[0] for e in self.gh.escritas], ['issues/7/labels/fila', 'issues/7/comments'])

    def test_qa_sem_parecer_nao_prende_a_fila(self):
        f = self.fila_sem_entrega()
        with mock.patch.object(fila.subprocess, 'Popen'), mock.patch.object(fila.subprocess, 'run') as rodar:
            f.pedir_qa(7, A)
            f.pedir_qa(7, A)
            with self.assertRaises(fila.ForaDaFila):
                f.pedir_qa(7, A)
        self.assertEqual(rodar.call_count, 2)


if __name__ == '__main__':
    unittest.main()

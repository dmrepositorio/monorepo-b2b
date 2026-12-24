import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from contrato import ContratoInvalido, ler_criterios, rodar_prova, spec_dos_commits  # noqa: E402

BOA = '# SPEC\n\n### CA-01: um\ntexto\n\n**Prova:** `true`\n\n### CA-02: dois\n\n**Prova:** `true`\n**Prova:** `false`\n\n## Limites\n'


class Contrato(unittest.TestCase):
    def test_a_spec_vem_do_commit_mais_recente(self):
        nova, antiga = 'x\n\nSpec: docs/specs/9-nova.md\n', 'y\n\nSpec: docs/specs/8-antiga.md\n'
        self.assertEqual(spec_dos_commits(['sem linha', nova, antiga]), 'docs/specs/9-nova.md')

    def test_recusa_entrega_sem_spec_ou_fora_da_pasta(self):
        for mensagens in ([], ['sem linha'], ['Spec: ../fora.md'], ['Spec: docs/specs/../../x.md'], ['Spec: docs/specs/sem-issue.md']):
            with self.subTest(mensagens), self.assertRaises(ContratoInvalido):
                spec_dos_commits(mensagens)

    def test_le_os_criterios_e_todas_as_provas(self):
        self.assertEqual([(c['id'], len(c['provas'])) for c in ler_criterios(BOA)], [('CA-01', 1), ('CA-02', 2)])

    def test_recusa_criterio_sem_prova_fora_de_ordem_ou_repetido(self):
        for ruim in ('# vazia', BOA.replace('**Prova:** `true`', '', 1), BOA.replace('CA-02', 'CA-03'), BOA.replace('CA-02', 'CA-01'),
                     BOA.replace('`false`', '`   `'), BOA.replace('`false`', 'sem comando'), BOA + '\n### CA-3: mal escrito\n'):
            with self.subTest(ruim), self.assertRaises(ContratoInvalido):
                ler_criterios(ruim)

    def test_prova_que_falha_ou_nao_roda_teste_nenhum_nao_passa(self):
        for comando, passa in (('true', True), ('false', False), ('echo "Ran 0 tests in 0s"', False), ('comando-que-nao-existe', False), ('  ', False)):
            with self.subTest(comando):
                self.assertEqual(rodar_prova(comando)['passou'], passa)


if __name__ == '__main__':
    unittest.main()

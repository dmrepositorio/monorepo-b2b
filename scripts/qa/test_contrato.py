import os
import pathlib
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from contrato import ContratoInvalido, contrato, ler_criterios, rodar_prova, spec_dos_commits  # noqa: E402

BOA = '# SPEC\n\n### CA-01: um\ntexto\n\n**Prova:** `true`\n\n### CA-02: dois\n\n**Prova:** `true`\n**Prova:** `false`\n\n## Limites\n'


class Contrato(unittest.TestCase):
    def test_a_spec_vem_do_commit_mais_recente(self):
        nova, antiga = 'x\n\nSpec: docs/specs/9-nova.md\n', 'y\n\nSpec: docs/specs/8-antiga.md\n'
        self.assertEqual(spec_dos_commits(['sem linha', nova, antiga]), 'docs/specs/9-nova.md')

    def test_recusa_entrega_sem_spec_ou_fora_da_pasta(self):
        for mensagens in ([], ['sem linha'], ['Spec: ../fora.md'], ['Spec: docs/specs/../../x.md'], ['Spec: docs/specs/sem-issue.md']):
            with self.subTest(mensagens), self.assertRaises(ContratoInvalido):
                spec_dos_commits(mensagens)

    def test_a_spec_e_a_do_commit_e_nao_a_da_pasta(self):
        def git(*args):
            return subprocess.run(['git', '-c', 'user.name=t', '-c', 'user.email=t@t', *args], check=True, capture_output=True, text=True).stdout.strip()

        antes = os.getcwd()
        with tempfile.TemporaryDirectory() as p:
            os.chdir(p)
            try:
                git('init', '-q')
                git('commit', '-q', '--allow-empty', '-m', 'base')
                base = git('rev-parse', 'HEAD')
                spec = pathlib.Path('docs/specs/9-x.md')
                spec.parent.mkdir(parents=True)
                spec.write_text(BOA)
                git('add', '.')
                git('commit', '-q', '-m', 'x\n\nSpec: docs/specs/9-x.md')
                self.assertEqual(len(contrato(base)['criterios']), 2)
                spec.write_text('### CA-01: trocado\n\n**Prova:** `true`\n')
                with self.assertRaises(ContratoInvalido):
                    contrato(base)
            finally:
                os.chdir(antes)

    def test_le_os_criterios_e_todas_as_provas(self):
        self.assertEqual([(c['id'], len(c['provas'])) for c in ler_criterios(BOA)], [('CA-01', 1), ('CA-02', 2)])

    def test_recusa_criterio_sem_prova_fora_de_ordem_ou_repetido(self):
        for ruim in ('# vazia', BOA.replace('**Prova:** `true`', '', 1), BOA.replace('CA-02', 'CA-03'), BOA.replace('CA-02', 'CA-01'),
                     BOA.replace('`false`', '`   `'), BOA.replace('`false`', 'sem comando'), BOA + '\n### CA-3: mal escrito\n'):
            with self.subTest(ruim), self.assertRaises(ContratoInvalido):
                ler_criterios(ruim)

    def test_recusa_titulo_ou_prova_em_outro_formato(self):
        for linha in ('  ### CA-03: recuado', '## CA-03: outro nível', '### ca-03: minúsculo', '**CA-03:** negrito', '- CA-03: lista'):
            with self.subTest(linha), self.assertRaises(ContratoInvalido):
                ler_criterios(f'{BOA}\n{linha}\ntexto\n')
        for linha in ('  **Prova:** `true`', '**prova:** `true`', 'Prova: `true`', '- **Prova:** `true`'):
            with self.subTest(linha), self.assertRaises(ContratoInvalido):
                ler_criterios(BOA.replace('**Prova:** `false`', linha))

    def test_prova_que_falha_ou_nao_roda_teste_nenhum_nao_passa(self):
        for comando, passa in (('true', True), ('false', False), ('echo "Ran 0 tests in 0s"', False), ('comando-que-nao-existe', False), ('  ', False)):
            with self.subTest(comando):
                self.assertEqual(rodar_prova(comando)['passou'], passa)


if __name__ == '__main__':
    unittest.main()

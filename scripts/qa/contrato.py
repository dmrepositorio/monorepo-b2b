"""Lê o contrato de uma entrega a partir do SHA: commit → SPEC → critérios → provas (docs/specs/CONTRATO.md).

Uso: contrato.py conferir <base>          confere se o HEAD aponta uma SPEC válida
     contrato.py provas <base>            mostra a SPEC e os critérios em JSON
     contrato.py provar <base>            roda a prova de cada critério e mostra o resultado em JSON
"""
import json
import re
import subprocess
import sys

CRITERIO = re.compile(r'^### (CA-\d{2}): (.+)$', re.M)
PROVA = re.compile(r'^\*\*Prova:\*\* `(.+)`$', re.M)
CAMINHO = re.compile(r'docs/specs/\d+-[a-z0-9-]+\.md')
# Qualquer linha que pareça critério ou prova. Se não estiver no formato exato, seria ignorada em silêncio.
PARECE_CRITERIO = re.compile(r'^[^\w\n]*CA[^\w\n]*\d', re.M | re.I)
PARECE_PROVA = re.compile(r'^[^\w\n]*prova\b', re.M | re.I)
PRAZO = 600


class ContratoInvalido(Exception):
    pass


def spec_dos_commits(mensagens):
    """A linha `Spec:` mais recente. As mensagens vêm da mais nova para a mais antiga."""
    for mensagem in mensagens:
        achadas = re.findall(r'^Spec: (\S+)$', mensagem, re.M)
        if achadas:
            if not CAMINHO.fullmatch(achadas[-1]):
                raise ContratoInvalido(f'Caminho de SPEC inválido: {achadas[-1]}')
            return achadas[-1]
    raise ContratoInvalido('Nenhum commit da entrega tem a linha "Spec: docs/specs/<issue>-<assunto>.md".')


def ler_criterios(texto):
    partes = CRITERIO.split(texto)[1:]
    if len(partes) // 3 != len(PARECE_CRITERIO.findall(texto)):
        raise ContratoInvalido('Há critério mal escrito. Use "### CA-NN: título".')
    criterios = []
    for codigo, titulo, corpo in zip(partes[::3], partes[1::3], partes[2::3]):
        corpo = corpo.split('\n## ')[0]
        provas = [p.strip() for p in PROVA.findall(corpo)]
        # Prova vazia ou mal escrita passaria sem conferir nada.
        if not provas or not all(provas) or len(provas) != len(PARECE_PROVA.findall(corpo)):
            raise ContratoInvalido(f'{codigo} não tem prova, ou tem prova vazia ou mal escrita.')
        criterios.append({'id': codigo, 'titulo': titulo, 'provas': provas})
    esperados = [f'CA-{n:02}' for n in range(1, len(criterios) + 1)]
    if not criterios or [c['id'] for c in criterios] != esperados:
        raise ContratoInvalido('Os critérios precisam ser CA-01, CA-02... em ordem e sem repetir.')
    return criterios


def contrato(base):
    log = subprocess.run(['git', 'log', '--format=%B%x00', f'{base}..HEAD'], capture_output=True, text=True, check=True).stdout
    spec = spec_dos_commits(log.split('\0'))
    # As provas rodam na pasta: se ela não for igual ao commit, provariam outra coisa.
    if subprocess.run(['git', 'diff', '--quiet', 'HEAD']).returncode:
        raise ContratoInvalido('A pasta tem mudanças fora do commit.')
    texto = subprocess.run(['git', 'show', f'HEAD:{spec}'], capture_output=True, text=True)
    if texto.returncode:
        raise ContratoInvalido(f'A SPEC {spec} não existe neste commit.')
    return {'spec': spec, 'criterios': ler_criterios(texto.stdout)}


def rodar_prova(comando):
    if not comando.strip():
        return {'comando': comando, 'passou': False, 'saida': 'Prova vazia.'}
    try:
        r = subprocess.run(['bash', '-c', comando], capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=PRAZO)
    except subprocess.TimeoutExpired:
        return {'comando': comando, 'passou': False, 'saida': f'Passou de {PRAZO} segundos.'}
    texto = r.stdout + r.stderr
    # Um filtro que não acha teste nenhum termina bem no unittest antigo, mas não prova nada.
    vazio = re.search(r'^Ran 0 tests|No tests found|No test files found', texto, re.M)
    return {'comando': comando, 'passou': r.returncode == 0 and not vazio, 'saida': texto[-1500:]}


def principal(acao, base):
    try:
        c = contrato(base)
    except ContratoInvalido as erro:
        print(f'Contrato inválido: {erro}', file=sys.stderr)
        return 1
    if acao == 'conferir':
        print(f"Contrato: {c['spec']}, {len(c['criterios'])} critérios com prova.")
        return 0
    if acao == 'provar':
        for criterio in c['criterios']:
            criterio['provas'] = [rodar_prova(p) for p in criterio['provas']]
    print(json.dumps(c, ensure_ascii=False, indent=1))
    return 0


if __name__ == '__main__':
    if len(sys.argv) != 3 or sys.argv[1] not in ('conferir', 'provas', 'provar'):
        sys.exit(__doc__)
    sys.exit(principal(*sys.argv[1:]))

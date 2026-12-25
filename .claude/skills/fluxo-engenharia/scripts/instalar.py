"""Copia o kit para um checkout local sem sobrescrever configurações."""
import argparse
import json
from pathlib import Path

KIT = Path(__file__).resolve().parents[1]


def instalar(raiz, checks):
    raiz = raiz.resolve(strict=True)
    if not (raiz / ".git").exists():
        raise ValueError("Informe a raiz do checkout Git")
    if not checks or any(not c.strip() or c == "Evidências da entrega" for c in checks):
        raise ValueError("Informe os checks obrigatórios do projeto sem incluir o próprio fluxo")
    arquivos = {
        ".github/fluxo/fluxo.py": KIT / "scripts/fluxo.py",
        ".github/fluxo/executar.py": KIT / "scripts/executar.py",
        ".github/workflows/fluxo.yml": KIT / "templates/fluxo.yml",
        ".github/fluxo/README.md": KIT / "templates/uso.md",
    }
    conteudos = {raiz / nome: origem.read_bytes() for nome, origem in arquivos.items()}
    conteudos[raiz / ".github/fluxo/checks.json"] = (json.dumps(checks, ensure_ascii=False) + "\n").encode()
    for arquivo, conteudo in conteudos.items():
        if arquivo.resolve() != arquivo or (arquivo.exists() and arquivo.read_bytes() != conteudo):
            raise ValueError(f"Destino existente ou indireto. Revise antes de atualizar {arquivo}")
    for arquivo, conteudo in conteudos.items():
        if not arquivo.exists():
            arquivo.parent.mkdir(parents=True, exist_ok=True)
            with arquivo.open("xb") as destino:
                destino.write(conteudo)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("raiz", type=Path)
    parser.add_argument("--check", action="append", required=True)
    opcoes = parser.parse_args()
    try:
        instalar(opcoes.raiz, opcoes.check)
    except (ValueError, OSError) as erro:
        parser.error(str(erro))

"""Confere um relatório JSON e gera Markdown. Não executa o projeto."""
import argparse
import json
import re
from pathlib import Path

NIVEIS = ("BLOQUEANTE", "MAIOR", "MENOR", "ESTILO")
ETAPAS = ("Contexto", "Diff", "Histórico", "Escopo", "Impacto", "Arquitetura",
          "Código", "Testes", "Documentação e reúso", "Manutenção", "Segurança",
          "Plano", "Regras", "Consolidação", "Veredito")


def exigir(ok, erro):
    if not ok:
        raise ValueError(erro)


def campo(obj, chave):
    valor = obj.get(chave) if isinstance(obj, dict) else None
    exigir(isinstance(valor, str) and valor.strip() and len(valor.splitlines()) == 1
           and not valor.strip().startswith("<"), "Revise o campo " + chave)
    return re.sub(r"([\\\x60*_{}\[\]()<>#!|])", r"\\\1", valor.strip())


def conferir(dados):
    linhas = ["# Revisão de código", ""]
    for chave in ("repositorio", "base", "alvo", "sha_base", "sha_alvo", "escopo"):
        valor = campo(dados, chave)
        if chave.startswith("sha_"):
            exigir(re.fullmatch(r"[a-fA-F0-9]{40}(?:[a-fA-F0-9]{24})?", valor), "SHA inválido")
        linhas.append("- " + chave + " · " + valor)
    exigir(dados["sha_base"].strip().lower() != dados["sha_alvo"].strip().lower(), "SHAs iguais")
    etapas = dados.get("etapas")
    exigir(isinstance(etapas, dict) and set(etapas) == set(ETAPAS), "Confira as 15 etapas")
    linhas += ["", "## Etapas", ""]
    for i, nome in enumerate(ETAPAS, 1):
        texto = campo(etapas, nome)
        exigir(texto.casefold() not in ("não aplicável", "n/a"), "Justifique " + nome)
        linhas.append(f"{i}. **{nome}** — {texto}")
    achados = dados.get("achados")
    exigir(isinstance(achados, list), "Informe os achados em lista")
    totais = dict.fromkeys(NIVEIS, 0)
    falha = False
    linhas += ["", "## Achados", ""]
    for item in achados:
        nivel = campo(item, "gravidade")
        exigir(nivel in NIVEIS, "Gravidade inválida")
        totais[nivel] += 1
        linhas.append("### " + nivel + " · " + campo(item, "local"))
        for chave in ("evidencia", "impacto", "recomendacao"):
            linhas.append("- " + chave + " · " + campo(item, chave))
        mitigacao = item.get("mitigacao")
        if mitigacao is not None:
            linhas.append("- Mitigação · " + campo(mitigacao, "fonte") + " · " + campo(mitigacao, "medida"))
        if nivel == "BLOQUEANTE" or (nivel == "MAIOR" and mitigacao is None):
            falha = True
        linhas.append("")
    exigir(totais == dados.get("contagens") and all(type(n) is int for n in dados["contagens"].values()),
           "Contagens divergentes")
    resultado = "FAIL" if falha else "PASS"
    exigir(dados.get("veredito") == resultado, "Veredito divergente dos achados")
    linhas += [" | ".join(f"{k} {v}" for k, v in totais.items()), "",
               "Conferência de formato: conforme", "", resultado]
    return "\n".join(linhas) + "\n"


def sem_duplicatas(pares):
    obj = dict(pares)
    exigir(len(obj) == len(pares), "Chave JSON repetida")
    return obj


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("arquivo", type=Path)
    parser.add_argument("--saida", type=Path)
    args = parser.parse_args()
    try:
        exigir(args.arquivo.is_file() and args.arquivo.stat().st_size <= 2000000, "Entrada inválida")
        texto = conferir(json.loads(args.arquivo.read_text(encoding="utf-8"), object_pairs_hook=sem_duplicatas))
        if args.saida:
            exigir(args.saida.suffix == ".md", "A saída deve ser Markdown")
            with args.saida.open("x", encoding="utf-8") as relatorio:
                relatorio.write(texto)
        else:
            print(texto, end="")
    except (ValueError, OSError, RecursionError) as erro:
        parser.exit(1, f"Formato não confirmado: {erro}\n")

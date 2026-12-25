"""Adaptador somente leitura para GitHub CLI e arquivos JSON locais."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys

from fluxo import avaliar

PASTA = Path(__file__).resolve().parent


def sem_duplicatas(pares):
    itens = dict(pares)
    if len(itens) != len(pares):
        raise ValueError("Campo repetido")
    return itens


def bloco(texto, nome):
    trechos = re.findall(r"^```" + re.escape(nome) + r"[ \t]*\n(.*?)^" + r"```[ \t]*$",
                         (texto or "").replace("\r", ""), re.M | re.S)
    if len(trechos) != 1:
        raise ValueError(f"Informe um bloco {nome}")
    registro = json.loads(trechos[0], object_pairs_hook=sem_duplicatas)
    if not isinstance(registro, dict):
        raise ValueError("O bloco precisa conter um objeto")
    return registro


def api(caminho, paginar=False):
    if paginar:
        # Compatível também com GitHub CLI sem --slurp.
        itens = []
        for pagina in range(1, 101):
            lote = api(f"{caminho}&page={pagina}")
            itens.extend(lote)
            if len(lote) < 100:
                return itens
        raise ValueError("Excesso de páginas de revisões")
    comando = ["gh", "api", "--method", "GET", caminho]
    return json.loads(subprocess.check_output(comando, timeout=60, stderr=subprocess.DEVNULL))


def github(repo, numero, fase, somente_issue=False, origem=None):
    if not re.fullmatch(r"[\w.-]+/[\w.-]+", repo) or numero < 1:
        raise ValueError("Repositório ou número inválido")
    raiz = "repos/" + repo
    pr = None
    if somente_issue:
        issue = numero
    else:
        url = f"{raiz}/pulls/{numero}"
        dados = api(url)
        evidencia = bloco(dados["body"], "dm-evidencias")
        issue = evidencia["issue"]
        if type(issue) is not int or issue < 1:
            raise ValueError("Issue inválida")
        if origem is not None and issue != origem:
            raise ValueError("O PR pertence a outra atividade")
        sha = dados["head"]["sha"]
        if not re.fullmatch("[a-f0-9]{40}", sha):
            raise ValueError("SHA inválido")
        if dados["state"] != "open" and not dados["merged"]:
            raise ValueError("PR encerrado sem integração")
        pr = dict(numero=numero, issue=issue, sha=sha, autor=dados["user"]["login"],
                  rascunho=dados["draft"], evidencias=evidencia,
                  integrado=dados["merge_commit_sha"] if dados["merged"] else None)
        if fase == "integracao":
            revisoes = api(url + "/reviews?per_page=100", True)
            pr["revisoes"] = [dict(login=r["user"]["login"], estado=r["state"], sha=r["commit_id"])
                              for r in revisoes if r["user"]["type"] == "User"]
            pr["exigidos"] = json.loads((PASTA / "checks.json").read_text())
            if not isinstance(pr["exigidos"], list) or not all(isinstance(n, str) and n.strip()
                                                              for n in pr["exigidos"]):
                raise ValueError("Lista de checks inválida")
            # Considere apenas o último resultado do GitHub Actions no SHA consultado.
            execucoes = api(f"{raiz}/commits/{sha}/check-runs?filter=latest&per_page=100")
            if execucoes["total_count"] > len(execucoes["check_runs"]):
                raise ValueError("Lista incompleta de checks")
            pr["checks"] = {}
            for check in execucoes["check_runs"]:
                if check["app"]["slug"] != "github-actions" or check["head_sha"] != sha:
                    continue
                nome = check["name"]
                resultado = check["conclusion"] if check["status"] == "completed" else "pending"
                pr["checks"][nome] = resultado if nome not in pr["checks"] else "duplicado"
    chamado = api(f"{raiz}/issues/{issue}")
    if "pull_request" in chamado:
        raise ValueError("A referência precisa ser uma issue")
    ficha = bloco(chamado["body"], "dm-fluxo")
    if somente_issue and ficha.get("nivel") == "atividade" and "pr" in ficha:
        if type(ficha["pr"]) is not int or ficha["pr"] < 1:
            raise ValueError("Referência de PR inválida")
        return github(repo, ficha["pr"], fase, origem=issue)
    if pr and ficha.get("pr", numero) != numero:
        raise ValueError("A atividade já aponta para outro PR")
    if pr and (not pr["integrado"] and chamado["state"] != "open"):
        raise ValueError("Issue fechada antes da integração")
    if pr:
        atual = api(url)
        if atual["head"]["sha"] != sha or any(
                atual[k] != dados[k] for k in ("body", "state", "draft", "merged")):
            raise ValueError("O PR mudou durante a leitura")
    return dict(avaliar(ficha, pr, fase), repositorio=repo, issue=issue)


def publicar_saida(resultado):
    # Não expor texto livre da issue nem instruções não confiáveis nos canais do runner.
    campos = ("papel", "etapa", "fluxo", "liberado")
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a") as arquivo:
            for campo in campos:
                print(f"{campo}={str(resultado[campo]).lower()}", file=arquivo)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as arquivo:
            print("## Fluxo de engenharia", file=arquivo)
            for campo in campos:
                print(f"- {campo} — {resultado[campo]}", file=arquivo)
            print("- Métodos — " + ", ".join(resultado["skills"]), file=arquivo)
            for item in resultado["pendencias"]:
                print("- " + re.sub(r"[^\w .·-]", " ", item)[:160], file=arquivo)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    origem = parser.add_mutually_exclusive_group(required=True)
    origem.add_argument("--arquivo", type=Path)
    origem.add_argument("--pr", type=int)
    origem.add_argument("--issue", type=int)
    parser.add_argument("--repo", default=os.getenv("GITHUB_REPOSITORY", ""))
    parser.add_argument("--fase", choices=["revisao", "integracao"], default="revisao")
    args = parser.parse_args()
    try:
        if args.arquivo:
            entrada = json.loads(args.arquivo.read_text(), object_pairs_hook=sem_duplicatas)
            resultado = avaliar(entrada["ficha"], entrada.get("pr"), args.fase)
        else:
            numero = args.issue if args.issue is not None else args.pr
            resultado = github(args.repo, numero, args.fase, args.issue is not None)
        publicar_saida(resultado)
        if not os.getenv("GITHUB_ACTIONS"):
            print(json.dumps(resultado, ensure_ascii=False, indent=2))
        return 0 if resultado["liberado"] or args.issue is not None else 1
    except (KeyError, TypeError, ValueError, OSError, subprocess.SubprocessError) as erro:
        if type(erro) is ValueError:
            print(str(erro), file=sys.stderr)
            return 2
        print("Verificação indisponível. Confira o bloco JSON, versão e acesso ao GitHub.",
              type(erro).__name__, file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())

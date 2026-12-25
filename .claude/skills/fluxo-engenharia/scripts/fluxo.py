"""Decisões determinísticas. A ficha é dado, nunca um comando."""
import re

PAPEIS = {
    "dm_triagem": ["ia-triage", "ia-spec"],
    "dm_lider": ["praticas-engenharia"],
    "dm_arquiteto": ["architect", "task-contract"],
    "dm_developer": ["ia-developer", "qae-plan"],
    "dm_qualidade": ["ia-codereview", "validator"],
    "dm_entrega": ["guia-checklist", "guia-entrega"],
}
RISCOS = {"acesso", "dados", "contrato", "integracao", "concorrencia", "infra", "interface"}
TIPOS = {"consulta", "reteste", "documentacao", "bug", "funcionalidade", "refatoracao"}


def texto(valor):
    return isinstance(valor, str) and valor.strip().casefold() not in {
        "", "-", "...", "todo", "pendente", "a definir", "n/a", "tbd"
    }


def faltas(registro, campos):
    return [campo for campo in campos.split() if not texto(registro.get(campo))]


def mapa(valor):
    return valor if isinstance(valor, dict) else {}


def classificar(ficha):
    tipo, impacto = ficha.get("tipo"), ficha.get("impacto")
    riscos = ficha.get("riscos")
    criterios = mapa(ficha.get("criterios"))
    if (tipo not in TIPOS or tipo in {"consulta", "reteste"}
            or impacto not in {"local", "amplo"} or not criterios
            or not all(re.fullmatch(r"AC-[0-9]{2,}", k) and texto(v) for k, v in criterios.items())
            or not isinstance(riscos, list) or any(r not in RISCOS for r in riscos)
            or (tipo == "bug" and not texto(ficha.get("causa")))):
        return "diagnostico"
    if tipo in {"bug", "documentacao"} and impacto == "local" and not riscos:
        return "curto"
    return "completo"


def provas_pendentes(ficha, pr):
    evidencias = mapa(pr.get("evidencias"))
    pendencias = []
    if not re.fullmatch("[a-f0-9]{40}", str(pr.get("sha"))) or evidencias.get("sha") != pr.get("sha"):
        pendencias.append("Evidências ausentes ou de outro SHA")
    par = evidencias.get("participantes")
    if not isinstance(par, list) or not par or not all(map(texto, par)):
        pendencias.append("Identificar participantes")
    tipo = ficha["tipo"]
    if tipo in {"bug", "funcionalidade"}:
        pendencias += faltas(evidencias, "red green")
    if tipo == "refatoracao":
        pendencias += faltas(evidencias, "antes depois")
    riscos = set(ficha["riscos"])
    if "acesso" in riscos:
        pendencias += faltas(evidencias, "permitido negado")
    if "interface" in riscos:
        pendencias += faltas(evidencias, "teclado toque")
    for codigo in ficha["criterios"]:
        prova = mapa(mapa(evidencias.get("provas")).get(codigo))
        pendencias += [f"{codigo} · {campo}" for campo in faltas(prova, "oraculo observado fonte")]
        if prova.get("resultado") != "passou":
            pendencias.append(f"{codigo} · prova não aprovada")
        metodo = prova.get("metodo")
        if metodo not in {"unitario", "integracao", "contrato", "e2e", "inspecao", "mock"}:
            pendencias.append(f"{codigo} · método inválido")
        if riscos & {"acesso", "integracao", "concorrencia", "dados"} and metodo not in {"integracao", "e2e"}:
            pendencias.append(f"{codigo} · falta prova integrada")
    return pendencias


def revisao_pendente(pr):
    autores = {nome.casefold() for nome in pr["evidencias"]["participantes"]}
    autores.add(pr["autor"].casefold())
    decisoes = {}
    for parecer in pr.get("revisoes", []):
        login = parecer["login"].casefold()
        estado = parecer["estado"]
        if estado in {"APPROVED", "CHANGES_REQUESTED", "DISMISSED"}:
            decisoes[login] = (estado, parecer["sha"])
    if any(estado == "CHANGES_REQUESTED" for estado, _ in decisoes.values()):
        return ["Há pedido de alteração em aberto"]
    if not any(login not in autores and decisao == ("APPROVED", pr["sha"])
               for login, decisao in decisoes.items()):
        return ["Falta aprovação independente no SHA atual"]
    return []


def avaliar(ficha, pr=None, fase="revisao"):
    if fase not in {"revisao", "integracao"}:
        raise ValueError("Fase inválida")
    nivel = ficha.get("nivel")
    fluxo = "completo"

    def saida(etapa, papel, pendencias=()):
        metodos = list(PAPEIS[papel])
        if papel == "dm_qualidade" and isinstance(ficha.get("riscos"), list):
            if "interface" in ficha["riscos"]:
                metodos.append("guia-frontend")
            if "acesso" in ficha["riscos"] or "dados" in ficha["riscos"]:
                metodos.append("guia-seguro")
        return dict(fluxo=fluxo, etapa=etapa, papel=papel, skills=metodos,
                    pendencias=list(pendencias), liberado=not pendencias,
                    contexto=ficha, pr=pr and pr.get("numero"), sha=pr and pr.get("sha"))

    if ficha.get("bloqueio") or ficha.get("dependencias"):
        return saida("bloqueado", "dm_lider", ["Resolver dependências e bloqueios"])
    if nivel in {"feature", "epico"}:
        if pr or fase == "integracao":
            return saida("triagem", "dm_triagem", ["Vincule o PR a uma atividade"])
        if nivel == "feature":
            sequencia = [("homologacao", "publico atividades homologacao"),
                         ("implantacao", "versao"), ("confirmar_acesso", "acesso aceite monitoramento")]
        else:
            sequencia = [("planejamento", "publico indicador inicial meta fonte data"),
                         ("entregas", "features"), ("avaliacao", "medicao resultado")]
        for etapa, campos in sequencia:
            if pendencias := faltas(ficha, campos):
                return saida(etapa, "dm_lider" if nivel == "epico" else "dm_entrega", pendencias)
        if nivel == "epico" and ficha["resultado"] != "atingido":
            if ficha["resultado"] not in {"parcial", "nao_atingido", "inconclusivo"}:
                return saida("avaliacao", "dm_lider", ["Resultado desconhecido"])
            if pendencias := faltas(ficha, "decisao motivo"):
                return saida("avaliacao", "dm_lider", pendencias)
            return saida("decisao_registrada", "dm_lider")
        return saida("concluida", "dm_entrega")

    fluxo = classificar(ficha)
    if nivel != "atividade":
        return saida("triagem", "dm_triagem", ["Nível desconhecido"])
    if fluxo == "diagnostico":
        r = saida("diagnostico", "dm_triagem", ["Confirmar causa, impacto, riscos e aceite antes de editar"])
        r["skills"] = ["ia-triage", "ia-diagnosis"]
        return r
    lacunas = faltas(ficha, "objetivo abordagem limites responsavel")
    if type(ficha.get("feature")) is not int or ficha["feature"] < 1:
        lacunas.append("Feature de origem")
    if lacunas:
        return saida("triagem", "dm_triagem", lacunas)
    if ficha.get("dependencias") != []:
        return saida("bloqueado", "dm_lider", ["Resolver dependências e bloqueios"])
    if fluxo == "completo" and (plano := faltas(ficha, "plano reversao aprovacao")):
        return saida("planejamento", "dm_arquiteto", plano)
    if not pr:
        return saida("implementacao", "dm_developer", ["Falta PR"] if fase == "integracao" else [])
    if pendencias := provas_pendentes(ficha, pr):
        return saida("implementacao", "dm_developer", pendencias)
    if pr.get("integrado"):
        validacao = mapa(ficha.get("validacao"))
        autores = [n.casefold() for n in pr["evidencias"]["participantes"] + [pr["autor"]]]
        if validacao.get("resultado") == "falhou" and validacao.get("versao") == pr["integrado"]:
            return saida("correcao", "dm_developer", ["Reproduzir falha da validação na mesma atividade"])
        if (faltas(validacao, "revisor fonte") or validacao.get("versao") != pr["integrado"]
                or validacao["revisor"].casefold() in autores
                or validacao.get("resultado") != "passou"):
            return saida("validacao", "dm_qualidade", ["Validar em Developer na versão integrada"])
        return saida("concluida", "dm_entrega")
    if fase == "revisao":
        return saida("revisao", "dm_qualidade")
    if pendencias := revisao_pendente(pr):
        return saida("revisao", "dm_qualidade", pendencias)
    checks = pr.get("exigidos")
    if not checks:
        return saida("ci", "dm_entrega", ["Definir checks obrigatórios"])
    if pendencias := [nome for nome in checks if pr.get("checks", {}).get(nome) != "success"]:
        return saida("ci", "dm_entrega", pendencias)
    if pr.get("rascunho") is not False:
        return saida("rascunho", "dm_developer", ["Retirar de rascunho"])
    return saida("apto_para_integracao", "dm_entrega")

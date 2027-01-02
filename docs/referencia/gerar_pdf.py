"""Gera o PDF dos parâmetros de pedido a partir das medições no ERP."""
from fpdf import FPDF

AZUL = (31, 78, 121)
CINZA = (95, 99, 104)
CINZA_CLARO = (242, 243, 245)
VERM = (176, 0, 32)
PRETO = (32, 33, 36)
BRANCO = (255, 255, 255)


class PDF(FPDF):
    def header(self):
        if self.page_no() == 1:
            return
        self.set_font("DejaVu", "", 7.5)
        self.set_text_color(*CINZA)
        self.cell(0, 6, "Criação de pedido no ERP — parâmetros", align="L")
        self.ln(7)

    def footer(self):
        self.set_y(-14)
        self.set_font("DejaVu", "", 7.5)
        self.set_text_color(*CINZA)
        self.cell(0, 6, "Social Distribuidora · API B2B", align="L")
        self.cell(0, 6, f"{self.page_no()}", align="R")


FONTE = "/usr/share/fonts/dejavu"
pdf = PDF(format="A4")
pdf.add_font("DejaVu", "", f"{FONTE}/DejaVuSans.ttf")
pdf.add_font("DejaVu", "B", f"{FONTE}/DejaVuSans-Bold.ttf")
pdf.set_auto_page_break(auto=True, margin=18)
pdf.set_margins(16, 16, 16)
pdf.add_page()

W = 178  # largura útil


def titulo(txt, size=15, space_before=6):
    pdf.ln(space_before)
    pdf.set_font("DejaVu", "B", size)
    pdf.set_text_color(*AZUL)
    pdf.multi_cell(W, 7, txt)
    pdf.ln(1)


def subtitulo(txt):
    pdf.ln(3)
    pdf.set_font("DejaVu", "B", 10.5)
    pdf.set_text_color(*PRETO)
    pdf.multi_cell(W, 5.5, txt)
    pdf.ln(1)


def paragrafo(txt, size=9, cor=PRETO):
    pdf.set_font("DejaVu", "", size)
    pdf.set_text_color(*cor)
    pdf.multi_cell(W, 4.6, txt)
    pdf.ln(1.5)


def alerta(txt):
    """Bloco destacado para os pontos de atenção."""
    pdf.ln(1)
    y0 = pdf.get_y()
    pdf.set_font("DejaVu", "", 9)
    pdf.set_text_color(*PRETO)
    pdf.set_fill_color(253, 240, 240)
    pdf.set_x(16)
    pdf.multi_cell(W, 4.8, txt, fill=True, border=0)
    y1 = pdf.get_y()
    pdf.set_draw_color(*VERM)
    pdf.set_line_width(0.8)
    pdf.line(16, y0, 16, y1)
    pdf.set_line_width(0.2)
    pdf.ln(2)


def tabela(cabecalho, linhas, larguras, destaque=None):
    """destaque: índices de linha para pintar em vermelho claro."""
    destaque = destaque or []
    pdf.set_font("DejaVu", "B", 8)
    pdf.set_fill_color(*AZUL)
    pdf.set_text_color(*BRANCO)
    for txt, w in zip(cabecalho, larguras):
        pdf.cell(w, 6.5, txt, fill=True, border=0)
    pdf.ln(6.5)

    pdf.set_font("DejaVu", "", 8)
    for i, linha in enumerate(linhas):
        # altura da linha = maior número de quebras entre as colunas
        alturas = []
        for txt, w in zip(linha, larguras):
            alturas.append(len(pdf.multi_cell(w - 2, 4, str(txt), split_only=True)))
        h = max(alturas) * 4 + 1.5

        if pdf.get_y() + h > pdf.h - 20:
            pdf.add_page()
            pdf.set_font("DejaVu", "B", 8)
            pdf.set_fill_color(*AZUL)
            pdf.set_text_color(*BRANCO)
            for txt, w in zip(cabecalho, larguras):
                pdf.cell(w, 6.5, txt, fill=True, border=0)
            pdf.ln(6.5)
            pdf.set_font("DejaVu", "", 8)

        if i in destaque:
            pdf.set_fill_color(253, 240, 240)
        elif i % 2 == 0:
            pdf.set_fill_color(*CINZA_CLARO)
        else:
            pdf.set_fill_color(*BRANCO)

        x0, y0 = pdf.get_x(), pdf.get_y()
        pdf.rect(x0, y0, sum(larguras), h, style="F")
        pdf.set_text_color(*PRETO)
        for txt, w in zip(linha, larguras):
            x, y = pdf.get_x(), pdf.get_y()
            pdf.multi_cell(w - 2, 4, str(txt), align="L")
            pdf.set_xy(x + w, y)
        pdf.set_xy(x0, y0 + h)
    pdf.ln(3)


# ─────────────────────────── CAPA ───────────────────────────
pdf.ln(6)
pdf.set_font("DejaVu", "B", 20)
pdf.set_text_color(*AZUL)
pdf.multi_cell(W, 9, "Criação de pedido no ERP")
pdf.set_font("DejaVu", "", 12)
pdf.set_text_color(*CINZA)
pdf.multi_cell(W, 6, "O que é obrigatório, o que é opcional e o que falta enviar")
pdf.ln(3)
pdf.set_draw_color(*AZUL)
pdf.set_line_width(0.6)
pdf.line(16, pdf.get_y(), 16 + W, pdf.get_y())
pdf.set_line_width(0.2)
pdf.ln(5)

paragrafo(
    "Levantado no Sankhya de homologação (SANKHYA_HML) pelos serviços "
    "CACSP.incluirNota e CACSP.incluirAlterarItemNota — a mesma via que a API B2B usa.",
    size=9.5,
)
paragrafo(
    "Método: nada foi deduzido por NOT NULL nem por leitura de gatilho. Criei um pedido "
    "que funciona e removi um campo de cada vez, gravando de novo, para ver qual o ERP "
    "recusa. Cada linha das tabelas é uma tentativa real. Onde o campo é opcional, "
    "conferi no banco em que valor ele ficou quando omitido — porque \"aceita sem\" "
    "não é o mesmo que \"não faz falta\".",
    size=9.5,
    cor=CINZA,
)

# ─────────────────────── 1. CABEÇALHO ───────────────────────
titulo("1. Cabeçalho")
subtitulo("1.1 Obrigatórios — o ERP recusa sem eles")

tabela(
    ["Campo", "Representa", "Valor hoje", "De onde vem"],
    [
        ["DTNEG", "Data da negociação", "23/07/2026", "gerado pela API"],
        ["CODPARC", "Cliente", "23639", "TGFPAR — escolhido na tela"],
        ["CODEMP", "Empresa que vende", "1 = SOCIAL\nDISTRIBUIDORA", "TSIEMP — vem do login"],
        ["CODTIPOPER", "TOP, tipo de operação", "1000 = ORÇAMENTO DE\nVENDA INTERNO", "TGFTOP — fixo no código"],
        ["TIPMOV", "Tipo de movimento", "'P' = Pedido", "fixo no código"],
    ],
    [24, 42, 46, 66],
)

paragrafo("Mensagens exatas quando o campo falta:", size=8.5, cor=CINZA)
tabela(
    ["Campo", "Mensagem de recusa do ERP"],
    [
        ["DTNEG", "O campo 'Data de Negociação' é obrigatório!"],
        ["CODPARC", "O parceiro deve ser diferente de zero na nota de Nro Único"],
        ["CODEMP", "O campo 'Empresa' é obrigatório!"],
        ["CODTIPOPER", "O campo 'Tipo de Operação' é obrigatório!"],
        ["TIPMOV", "Tipo de movimento não informado (TIPMOV)."],
    ],
    [26, 152],
)

subtitulo("1.2 Opcionais que já enviamos — atenção ao que viram se omitidos")
tabela(
    ["Campo", "Representa", "Valor hoje", "De onde vem", "Se omitir"],
    [
        ["CODEMPNEGOC", "Empresa de negociação", "1", "cópia de CODEMP", "vira 1"],
        ["DHTIPOPER", "Versão vigente da TOP", "26/01/2023\n10:38:30", "TGFTOP, max(DHALTER) —\nbuscado em runtime", "resolve\nsozinho"],
        ["CODVEND", "Vendedor", "49 = MURILO-\nVENDEDOR", "user_integrations.\nseller_code (login)", "vira 0 —\nperde\ncomissão"],
        ["CODTIPVENDA", "Forma de pagamento", "60 = VENDA-28", "TGFTPV — escolhido\nna tela", "vira 36 —\nmuda o\nprazo"],
        ["CODNAT", "Natureza da operação", "6010101 = RECEITA\nDE VENDAS DE\nMERCADORIAS", "TGFNAT — fixo no\ncódigo", "vira 0"],
        ["CODCENCUS", "Centro de resultado", "1302007 =\nDEPARTAMENTO\nDE VENDAS", "TSICUS — fixo no\ncódigo", "vira 0"],
        ["TIPFRETE", "Frete incluso ou extra", "'S' = Incluso", "fixo no código", "vira 'S'"],
    ],
    [25, 36, 39, 45, 33],
    destaque=[2, 3, 4, 5],
)

alerta(
    "As quatro linhas destacadas são o ponto de atenção: o ERP não reclama, mas grava "
    "zero (ou o padrão do cliente). É perda silenciosa — vendedor sem comissão, "
    "natureza e centro de resultado zerados. Enviamos os quatro, mas CODNAT e "
    "CODCENCUS estão fixos no código, tirados dos 64 pedidos reais do vendedor 49. "
    "Precisam ser confirmados para os demais casos."
)

subtitulo("1.3 Falta enviar — os pedidos reais enviam e nós não")
tabela(
    ["Campo", "Representa", "Nos pedidos reais", "De onde deveria vir"],
    [
        ["DTPREVENT", "Previsão de entrega", "100% preenchem", "NÃO SABEMOS — precisa\ndefinir"],
        ["AD_ORIGEM", "1 = Ativa (vendedor procurou)\n2 = Passiva (cliente procurou)", "100%, valor '1'\n(215.795 pedidos)", "TDDOPC — decidir qual\nvalor por tela"],
        ["CIF_FOB", "Quem contrata o frete", "F 84.553 · S 55.403\nC 45.154 · R 31.022", "TDDOPC — hoje\ngravamos 'S' (errado)"],
        ["CODPARCTRANSP", "Transportadora", "53% preenchem", "TGFPAR onde\nTRANSPORTADORA='S'"],
    ],
    [30, 56, 44, 48],
)

# ───────────────────────── 2. ITEM ─────────────────────────
pdf.add_page()
titulo("2. Item", space_before=0)
subtitulo("2.1 Obrigatórios")
tabela(
    ["Campo", "Representa", "Valor hoje", "De onde vem"],
    [
        ["CODPROD", "Produto", "142469", "TGFPRO — escolhido na tela"],
        ["QTDNEG", "Quantidade", "1", "digitado"],
        ["VLRUNIT", "Preço unitário", "109,37", "catálogo externo —\ndeveria ser TGFEXC"],
        ["VLRTOT", "Total do item", "qtd x unitário", "calculado pela API"],
        ["CODVOL", "Unidade", "'PC'", "TGFPRO.CODVOL — buscado\nautomaticamente"],
        ["VLRDESC", "Desconto em R$", "0", "fixo — obrigatório mesmo\nzerado"],
        ["PERCDESC", "Desconto em %", "0", "fixo — obrigatório mesmo\nzerado"],
    ],
    [24, 38, 36, 80],
    destaque=[2],
)

paragrafo(
    "NUNOTA vai fora do item e cru, não em {$: valor} — embrulhado, o ERP responde "
    "\"É necessário informar o atributo 'NUNOTA'\".",
    size=8.5,
    cor=CINZA,
)

subtitulo("2.2 Opcional e o que falta")
tabela(
    ["Campo", "Representa", "Situação", "De onde vem"],
    [
        ["CODLOCALORIG", "Local de estoque", "enviamos", "TGFEST — buscamos o de\nmaior saldo"],
        ["NUTAB", "Tabela de preço", "FALTA — 100%\ndos reais têm", "TGFPAR.CODTAB ->\nTGFTAB -> NUTAB"],
        ["PRECOBASE", "Preço de tabela", "FALTA — 100%\ndos reais têm", "TGFEXC (NUTAB + CODPROD\n-> VLRVENDA)"],
        ["ORIGEMBUSCA", "De onde veio o produto\nna busca", "FALTA", "interno do ERP"],
        ["AD_IDCONSULTA", "ID da pesquisa de produtos", "FALTA", "interno do ERP"],
        ["M3", "Metro cúbico (cubagem)", "FALTA", "interno do ERP"],
        ["AD_FLGVLRVALIDADO", "Marca preço unitário\nvalidado", "FALTA", "gatilho de validação\n(hoje DESABILITADO)"],
    ],
    [34, 46, 36, 62],
    destaque=[1, 2],
)

alerta(
    "O PREÇO ESTÁ ABAIXO DA TABELA.\n\n"
    "Nos pedidos reais, VLRUNIT = PRECOBASE = preço vindo da tabela do cliente. "
    "Hoje enviamos preço livre, do catálogo externo.\n\n"
    "Medido para o produto 142469 na TGFEXC:\n"
    "    tabela 2308 -> R$ 130,42        tabela 2141 -> R$ 120,76\n"
    "    nós enviamos -> R$ 109,37       (16% abaixo da tabela)\n\n"
    "O gatilho que validaria isso (TRG_CPND_TGFITE_VALVLRUNIT_SOC, \"Vlr. Unit "
    "Validado?\") está DESABILITADO — o banco não impede vender pelo preço errado.\n\n"
    "A definir: qual NUTAB vale para cada cliente, se o vendedor pode alterar o preço "
    "e com qual limite de desconto."
)

# ──────────────── 3. O QUE CADA CÓDIGO SIGNIFICA ────────────────
pdf.add_page()
titulo("3. O que cada código significa", space_before=0)
paragrafo(
    "Consultado no cadastro do próprio ERP: TGFNAT, TSICUS, TGFTOP, TGFTPV, TGFPAR "
    "e o dicionário de opções TDDOPC.",
    size=9,
    cor=CINZA,
)

subtitulo("3.1 Os códigos fixos que a API envia hoje")
tabela(
    ["Campo", "Valor", "Significa", "Cadastro"],
    [
        ["CODEMP", "1", "SOCIAL DISTRIBUIDORA PEÇAS E ACESSÓRIOS\n(razão: SOCIAL DISTRIBUIDORA LTDA)", "TSIEMP"],
        ["CODTIPOPER", "1000", "ORÇAMENTO DE VENDA — INTERNO", "TGFTOP"],
        ["DHTIPOPER", "26/01/2023\n10:38:30", "Versão vigente da TOP 1000. Ela tem 38\nversões; 340 mil pedidos usam esta", "TGFTOP"],
        ["CODNAT", "6010101", "RECEITA DE VENDAS DE MERCADORIAS", "TGFNAT"],
        ["CODCENCUS", "1302007", "DEPARTAMENTO DE VENDAS", "TSICUS"],
        ["TIPMOV", "'P'", "Pedido", "—"],
        ["TIPFRETE", "'S'", "Incluso (na nota). O outro valor é 'N' =\nExtra nota. Uso real: 216.151 'S' x 1 'N'", "TDDOPC"],
    ],
    [26, 24, 108, 20],
)

subtitulo("3.2 TOPs da família de pedido")
tabela(
    ["Código", "Descrição", "Situação"],
    [
        ["1000", "ORÇAMENTO DE VENDA — INTERNO", "ativa — é a que usamos"],
        ["1001", "ORÇAMENTO DE VENDA — EXTERNO", "ativa"],
        ["1002", "LISTAGEM DE PEDIDO", "ativa"],
        ["1003", "ORÇAMENTO COMPLEMENTAR — EXTERNO", "ativa"],
    ],
    [22, 96, 60],
)

subtitulo("3.3 CIF_FOB — quem contrata o frete")
tabela(
    ["Valor", "Significa", "Uso real (TOP 1000)"],
    [
        ["F", "FOB — contratação por conta do destinatário (o cliente)", "84.553"],
        ["S", "Sem frete", "55.403  <- é o que gravamos"],
        ["C", "CIF — contratação por conta do remetente (a Social)", "45.154"],
        ["R", "Transporte próprio do remetente", "31.022"],
        ["D", "Transporte próprio do destinatário", "—"],
        ["T", "Terceiros", "—"],
    ],
    [18, 106, 54],
    destaque=[1],
)

paragrafo(
    "A API grava 'S' (Sem frete) mesmo quando envia valor de frete. "
    "É contraditório e precisa ser definido.",
    size=8.5,
    cor=VERM,
)

subtitulo("3.4 AD_ORIGEM — campo customizado da Social")
tabela(
    ["Valor", "Opção cadastrada", "Uso real"],
    [
        ["1", "Ativa — o vendedor procurou o cliente", "215.795 pedidos"],
        ["2", "Passiva — o cliente procurou a empresa", "—"],
    ],
    [18, 106, 54],
)

paragrafo(
    "Isso responde a pergunta do B2B: quando a empresa compra sozinha pelo app, "
    "é venda passiva ('2'). Quando o vendedor monta o pedido, é ativa ('1'). "
    "Confirmar com o responsável.",
    size=8.5,
)

subtitulo("3.5 Tipos de negociação")
tabela(
    ["Código", "Descrição", "Observação"],
    [
        ["60", "VENDA — 28", "padrão da API; 5,8 milhões de pedidos"],
        ["36", "VENDA — 28/56", "o que o ERP assume se omitirmos o campo"],
        ["40", "VENDA — 30/45/60/75/90", ""],
        ["305", "A VISTA DEPÓSITO BANCÁRIO", ""],
        ["493", "CONFORME TABELA", "tem regra própria — ver seção 4"],
    ],
    [22, 66, 90],
)

paragrafo("Os \"à vista\", que têm regra de transportadora:", size=8.5, cor=CINZA)
tabela(
    ["Código", "Descrição"],
    [
        ["11", "À VISTA >= R$ 1.000,00 — 2%"],
        ["318", "À VISTA <= R$ 1.000,00 SD"],
        ["319", "À VISTA DINHEIRO"],
        ["399", "À VISTA >= R$ 3.000,00 — 3%"],
        ["403", "À VISTA >= R$ 4.000,00 — 10%"],
        ["417", "À VISTA <= R$ 1.000,00 SD"],
        ["486", "À VISTA >= R$ 5.000,00 — 5%"],
    ],
    [22, 156],
)

paragrafo(
    "Vários embutem desconto (2%, 3%, 5%, 10%) — mais um motivo para o preço "
    "não poder ser livre.",
    size=8.5,
)

subtitulo("3.6 Transportadoras permitidas nas vendas à vista")
tabela(
    ["Código", "Nome"],
    [
        ["1", "SOCIAL DISTRIBUIDORA LTDA"],
        ["10000", "RETIRAR NA SOCIAL"],
        ["10001", "SOCIAL-REDESPACHO"],
        ["29708", "MERCADO LIVRE"],
    ],
    [24, 154],
)

paragrafo(
    "Faz sentido: venda à vista pressupõe retirada no balcão ou entrega própria.",
    size=8.5,
    cor=CINZA,
)

subtitulo("3.7 CODVOL — unidade")
paragrafo(
    "Vem do cadastro do produto (TGFPRO.CODVOL), não é escolha nossa. "
    "Exemplo: produto 142469 -> 'PC' (peça). A API já busca automaticamente.",
    size=8.5,
)

# ─────────────── 4. REGRAS CONDICIONAIS ───────────────
pdf.add_page()
titulo("4. Regras condicionais", space_before=0)
paragrafo(
    "Não são campos — são recusas que dependem da situação do cliente ou da "
    "combinação escolhida.",
    size=9,
    cor=CINZA,
)

subtitulo("4.1 Conta de cobrança — já barrou um pedido nosso")
paragrafo("Gatilho TRG_INC_UPD_TGFCAB_AGP_SOCIAL. A regra é no cadastro do cliente:")
tabela(
    ["Situação do cliente", "O que o ERP exige"],
    [
        ["AD_IMPRIMEBOL = 'S'", "conta de faturamento diário"],
        ["AD_IMPRIMEBOL diferente de 'S'", "AD_CODCTABCOBOLGP (Banco Emissor de Boleto)"],
        ["CODTIPVENDA = 493", "não pode ter imprime-boleto E precisa da conta de\nagrupamento"],
    ],
    [62, 116],
)

alerta(
    "IMPACTO MEDIDO NA BASE INTEIRA\n\n"
    "Dos 30.834 clientes ativos, 14.511 (47%) NÃO passam nesta regra.\n"
    "Dos cadastrados nos últimos 24 meses, só 45% conseguem comprar.\n\n"
    "O gatilho tem uma exceção: libera quando stp_get_codusulogado é 7 ou 0. "
    "O usuário técnico da nossa API não é nenhum dos dois — por isso a regra aparece "
    "para nós e talvez não apareça para quem lança pelo Sankhya.\n\n"
    "PERGUNTA-CHAVE: qual usuário a integração deveria usar? Isso pode resolver este "
    "item e o do frete de uma vez."
)

subtitulo("4.2 Transportadora nas vendas à vista")
paragrafo(
    "Gatilho TRG_VAL_TRANSP_TIPNEG_SOCIAL. Se CODTIPVENDA for 11, 318, 319, 399, "
    "403, 417 ou 486, então AD_CODPARCREDESPACHO só pode ser 1, 10000, 10001 ou 29708."
)
paragrafo(
    "Atenção: 318 e 319 já aparecem na lista de formas de pagamento que a API oferece "
    "hoje. É uma recusa esperando para acontecer.",
    cor=VERM,
)

subtitulo("4.3 Bloqueios por cliente")
paragrafo(
    "\"Venda a prazo bloqueada para o parceiro X\"\n"
    "\"Tipo de negociação X não autorizado para o cliente Y — ver Grupo autorização\""
)
paragrafo(
    "Hoje GET /negotiations devolve as formas mais usadas, sem filtrar por cliente. "
    "A definir se deve filtrar."
)

subtitulo("4.4 Limite de crédito")
paragrafo(
    "LIMCRED nasce zerado: só 11% dos clientes cadastrados nos últimos 24 meses têm "
    "limite. Venda a prazo para cliente novo provavelmente esbarra nisso."
)

# ─────────────── 5. COMPORTAMENTOS A CONFIRMAR ───────────────
titulo("5. Comportamentos do serviço a confirmar")
tabela(
    ["Assunto", "Situação hoje", "A definir"],
    [
        ["VLRFRETE", "O CACSP aceita o campo e grava zero\nem silêncio — testado nos 4 caminhos.\nContornamos gravando por saveRecord\nnum segundo passo.", "Qual o caminho\ncorreto?"],
        ["Valores de\nfrete", "70.590 pedidos usam só 26 valores\ndistintos, todos redondos\n(7, 9, 5, 3, 11, 22)", "Existe tabela de\nfrete?"],
        ["Confirmação", "O pedido nasce em aberto\n(STATUSNOTA = 'A'). Não chamamos\nCACSP.confirmarNota.", "Deve confirmar\nautomático?"],
        ["Cabeçalho\nórfão", "Se o item falha, o cabeçalho fica\nsem itens. A API antiga limpava com\nDatasetSP.removeRecord.", "Apagar ou deixar\npara completar?"],
    ],
    [26, 104, 48],
)

# ─────────────── 6. RESUMO ───────────────
pdf.add_page()
titulo("6. Resumo por prioridade", space_before=0)
tabela(
    ["#", "Item", "Tipo", "Prioridade e motivo"],
    [
        ["1", "NUTAB / PRECOBASE — preço da tabela\ndo cliente", "Campo", "ALTA — hoje o preço\nsai 16% abaixo"],
        ["2", "Conta de cobrança no cadastro do\ncliente", "Regra", "ALTA — barra 47%\nda base"],
        ["3", "Usuário da integração (exceção 7/0)", "Config", "ALTA — pode resolver\no 2 e o frete juntos"],
        ["4", "CODNAT e CODCENCUS fixos no código", "Valor", "ALTA — confirmar se\nvalem sempre"],
        ["5", "DTPREVENT — previsão de entrega", "Campo", "Média"],
        ["6", "AD_ORIGEM — ativa ou passiva", "Campo", "Média"],
        ["7", "CIF_FOB — valor correto", "Campo", "Média"],
        ["8", "CODPARCTRANSP — transportadora", "Campo", "Média"],
        ["9", "Formas de pagamento filtradas por\ncliente", "Regra", "Média"],
        ["10", "Confirmar nota automaticamente", "Fluxo", "Baixa"],
        ["11", "Limpar cabeçalho órfão", "Fluxo", "Baixa"],
    ],
    [8, 78, 22, 70],
    destaque=[0, 1, 2, 3],
)

pdf.ln(2)
paragrafo(
    "Nota sobre os testes: este levantamento gravou 17 pedidos de teste em "
    "homologação (NUNOTA 3368348–3368370), a maioria sem itens — cada tentativa de "
    "omitir um campo cria um cabeçalho. Podem ser apagados quando quiser.",
    size=8,
    cor=CINZA,
)

saida = (
    "/tmp/claude-1000/-media-gilliard-Desenvolvimento-social-api-b2b/"
    "a5144df1-6922-42e1-83ce-7d5888261ffb/scratchpad/parametros-pedido.pdf"
)
pdf.output(saida)
print("gerado:", saida)

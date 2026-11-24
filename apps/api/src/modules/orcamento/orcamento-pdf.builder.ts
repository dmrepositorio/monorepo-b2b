import * as fs from 'node:fs';
import * as path from 'node:path';
import axios from 'axios';
import PDFDocument from 'pdfkit';
import type { OrcamentoDados, OrcamentoItemSnapshot } from './orcamento.types';

const PAGE_W = 841.89; // A4 Landscape width in pts
const PAGE_H = 595.28; // A4 Landscape height in pts
const MARGIN_X = 12;
const MARGIN_TOP = 6;
const CONTENT_W = PAGE_W - MARGIN_X * 2; // 817.89

const FOOTER_BAR_Y = PAGE_H - 72; // gray horizontal divider bar
const FOOTER_TEXT_Y = FOOTER_BAR_Y + 14;
const TABLE_MAX_Y = FOOTER_BAR_Y - 12;

const COLOR_ORANGE = '#F39200';
const COLOR_CREAM = '#F9F2DC';
const COLOR_GRAY_BAR = '#CCCCCC';
const COLOR_BLUE_DESC = '#0033CC';
const COLOR_RED = '#D32F2F';
const COLOR_FOOTER_TEXT = '#9E9E9E';
const COLOR_TEXT = '#111111';

const BANNER_CANDIDATES = [
  path.join(__dirname, 'assets', 'orcamento-banner.png'),
  path.join(
    process.cwd(),
    'src',
    'modules',
    'orcamento',
    'assets',
    'orcamento-banner.png',
  ),
  path.join(
    process.cwd(),
    'apps',
    'api',
    'src',
    'modules',
    'orcamento',
    'assets',
    'orcamento-banner.png',
  ),
];

let cachedBanner: Buffer | null | undefined;

function carregarBanner(): Buffer | null {
  if (cachedBanner !== undefined) return cachedBanner;
  for (const candidato of BANNER_CANDIDATES) {
    try {
      if (fs.existsSync(candidato)) {
        cachedBanner = fs.readFileSync(candidato);
        return cachedBanner;
      }
    } catch {
      // tenta próximo caminho
    }
  }
  cachedBanner = null;
  return null;
}

/**
 * Baixa as miniaturas dos produtos em paralelo (concorrência controlada) com
 * timeout curto. Imagem que falha ou demora fica em branco sem atrasar o PDF.
 */
async function carregarMiniaturas(
  itens: OrcamentoItemSnapshot[],
): Promise<Map<number, Buffer>> {
  const resultado = new Map<number, Buffer>();
  const urls = new Map<number, string>();
  for (const item of itens) {
    if (item.imagem_url && !urls.has(item.codprod)) {
      urls.set(item.codprod, item.imagem_url);
    }
  }
  if (!urls.size) return resultado;

  const entradas = [...urls.entries()];
  const CONCORRENCIA = 10;
  let idx = 0;

  async function worker() {
    while (idx < entradas.length) {
      const atual = entradas[idx++];
      if (!atual) break;
      const [codprod, url] = atual;
      try {
        const res = await axios.get<ArrayBuffer>(url, {
          responseType: 'arraybuffer',
          timeout: 3500,
          maxContentLength: 2 * 1024 * 1024,
        });
        const buf = Buffer.from(res.data);
        if (ehImagemSuportada(buf)) {
          resultado.set(codprod, buf);
        }
      } catch {
        // sem miniatura para este produto
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(CONCORRENCIA, entradas.length) }, () =>
      worker(),
    ),
  );
  return resultado;
}

/** PDFKit aceita PNG (89 50 4E 47) e JPEG (FF D8 FF). */
function ehImagemSuportada(buf: Buffer): boolean {
  if (buf.length < 8) return false;
  const png =
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const jpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  return png || jpg;
}

/**
 * Gera o PDF de Orçamento de Vendas no padrão visual da Social Distribuidora
 * (A4 paisagem, banner superior, Cliente, Pedido, Totais do Pedido, Itens com
 * miniaturas, linha TOTAL e rodapé de confidencialidade em todas as páginas —
 * parando antes de "ACEITAMOS CARTÃO DE CRÉDITO").
 */
export async function gerarPdfOrcamento(
  orcamento: OrcamentoDados,
  opcoes?: { baixarImagens?: boolean },
): Promise<Buffer> {
  const miniaturas =
    opcoes?.baixarImagens === false
      ? new Map<number, Buffer>()
      : await carregarMiniaturas(orcamento.itens);

  const banner = carregarBanner();

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: [PAGE_W, PAGE_H],
      margins: { top: MARGIN_TOP, bottom: 0, left: MARGIN_X, right: MARGIN_X },
      bufferPages: false,
      info: {
        Title: `Orçamento de Vendas #${orcamento.id}`,
        Author: 'Social Distribuidora',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const razao =
      orcamento.cliente_razao_social ||
      orcamento.cliente_nome ||
      `CLIENTE ${orcamento.codparc}`;

    const desenharRodape = () => {
      doc
        .save()
        .fillColor(COLOR_GRAY_BAR)
        .rect(MARGIN_X, FOOTER_BAR_Y, CONTENT_W, 11)
        .fill();

      const texto =
        `Este relatório é de uso restrito e confidencial pelas partes remetente e destinatária do documento. ` +
        `O destinatário ${razao} está ciente do contato cadastrado na Social Distribuidora Ltda no momento do envio das ` +
        `informações para realização de seu cadastro, estando a Social Distribuidora Ltda isenta de quaisquer responsabilidades pela cópia, ` +
        `transferência, armazenamento, propagação ou divulgação do presente documento enviado ao contato cadastrado, sendo esta responsabilidade ` +
        `única e exclusiva da ${razao}. A Social Distribuidora Ltda reserva-se o direito a quaisquer alterações ou retificações que se façam ` +
        `necessárias neste documento e nas informações nele contidas, não sofrendo por isto qualquer ingerência de cunho judicial ou extra judicial. ` +
        `Quaisquer dúvidas ou questionamentos relacionados às informações contidas neste relatório, entre em contato conosco. ` +
        `A Social Distribuidora agradece seu contato!`;

      doc
        .font('Helvetica')
        .fontSize(6.6)
        .fillColor(COLOR_FOOTER_TEXT)
        .text(texto, MARGIN_X, FOOTER_TEXT_Y, {
          width: CONTENT_W,
          align: 'justify',
          lineGap: 1.5,
        });
      doc.restore();
    };

    const desenharFaixaSecao = (titulo: string, y: number): number => {
      const h = 13.5;
      doc.save().fillColor(COLOR_ORANGE).rect(MARGIN_X, y, CONTENT_W, h).fill();
      doc
        .font('Helvetica-Bold')
        .fontSize(8)
        .fillColor(COLOR_TEXT)
        .text(titulo, MARGIN_X, y + 3, {
          width: CONTENT_W,
          align: 'center',
          lineBreak: false,
        });
      doc.restore();
      return y + h;
    };

    let y = MARGIN_TOP;

    // ── 1. Banner Superior (página 1) ────────────────────────────────────────
    if (banner) {
      const bannerH = 136;
      doc.image(banner, MARGIN_X, y, {
        width: CONTENT_W,
        height: bannerH,
      });
      y += bannerH + 2;
    } else {
      doc
        .save()
        .fillColor(COLOR_ORANGE)
        .rect(MARGIN_X, y, CONTENT_W, 38)
        .fill()
        .font('Helvetica-Bold')
        .fontSize(18)
        .fillColor('#FFFFFF')
        .text('SOCIAL DISTRIBUIDORA — ORÇAMENTO DE VENDAS', MARGIN_X, y + 10, {
          width: CONTENT_W,
          align: 'center',
        })
        .restore();
      y += 42;
    }

    // ── 2. CLIENTE ───────────────────────────────────────────────────────────
    y = desenharFaixaSecao('CLIENTE', y) + 4;
    const clienteStartY = y;

    const labelCliente = (
      rotulo: string,
      valor: string,
      x: number,
      yy: number,
      labelW: number,
      valW: number,
      negrito = false,
    ) => {
      doc
        .font('Helvetica-Bold')
        .fontSize(7.5)
        .fillColor(COLOR_TEXT)
        .text(rotulo, x, yy, { width: labelW, lineBreak: false });
      doc
        .font(negrito ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(7.5)
        .fillColor(COLOR_TEXT)
        .text(`: ${valor}`, x + labelW, yy, {
          width: valW,
          ellipsis: true,
          lineBreak: false,
        });
    };

    labelCliente(
      'Razão Social',
      orcamento.cliente_razao_social || orcamento.cliente_nome || '—',
      MARGIN_X + 2,
      clienteStartY,
      58,
      325,
      true,
    );
    labelCliente(
      'Nome',
      orcamento.cliente_nome || orcamento.cliente_razao_social || '—',
      MARGIN_X + 2,
      clienteStartY + 11,
      58,
      325,
      true,
    );
    labelCliente(
      'E-mail',
      orcamento.cliente_email || '—',
      MARGIN_X + 2,
      clienteStartY + 22,
      58,
      325,
      false,
    );
    labelCliente(
      'Endereço',
      orcamento.cliente_endereco || '—',
      MARGIN_X + 2,
      clienteStartY + 33,
      58,
      740,
      false,
    );

    // Coluna direita do CLIENTE (Perfil, CNPJ, I.E.)
    if (orcamento.cliente_perfil) {
      doc
        .font('Helvetica')
        .fontSize(7.5)
        .fillColor(COLOR_TEXT)
        .text(`Perfil : ${orcamento.cliente_perfil}`, MARGIN_X + 390, clienteStartY, {
          width: 220,
          ellipsis: true,
          lineBreak: false,
        });
    }
    doc
      .font('Helvetica')
      .fontSize(7.5)
      .fillColor(COLOR_TEXT)
      .text(
        `CNPJ : ${formatarDocumento(orcamento.cliente_cnpj) || '—'}`,
        MARGIN_X + 390,
        clienteStartY + 11,
        { width: 170, ellipsis: true, lineBreak: false },
      );
    doc
      .font('Helvetica')
      .fontSize(7.5)
      .fillColor(COLOR_TEXT)
      .text(
        `I.E. : ${orcamento.cliente_ie || '—'}`,
        MARGIN_X + 568,
        clienteStartY + 11,
        { width: 200, ellipsis: true, lineBreak: false },
      );

    y = clienteStartY + 46;

    // ── 3. PEDIDO ────────────────────────────────────────────────────────────
    y = desenharFaixaSecao('PEDIDO', y) + 5;
    const pedidoStartY = y;

    // Linha 1: Número Orçamento | Data | Vendedor
    doc
      .font('Helvetica-Bold')
      .fontSize(7.8)
      .fillColor(COLOR_TEXT)
      .text('Número Orçamento', MARGIN_X + 2, pedidoStartY + 2, {
        lineBreak: false,
      });
    doc
      .font('Helvetica-Bold')
      .fontSize(13)
      .fillColor(COLOR_TEXT)
      .text(String(orcamento.id), MARGIN_X + 96, pedidoStartY - 1, {
        lineBreak: false,
      });

    doc
      .font('Helvetica-Bold')
      .fontSize(7.8)
      .fillColor(COLOR_TEXT)
      .text('Data de Emissão', MARGIN_X + 185, pedidoStartY + 2, {
        lineBreak: false,
      });
    doc
      .font('Helvetica-Bold')
      .fontSize(8)
      .fillColor(COLOR_TEXT)
      .text(formatarData(orcamento.created_at), MARGIN_X + 265, pedidoStartY + 2, {
        lineBreak: false,
      });

    doc
      .font('Helvetica')
      .fontSize(7.8)
      .fillColor(COLOR_TEXT)
      .text(
        `Vendedor   ${orcamento.vendedor_nome || `Vendedor ${orcamento.codvend}`}`,
        MARGIN_X + 375,
        pedidoStartY + 2,
        { width: 430, ellipsis: true, lineBreak: false },
      );
    doc
      .font('Helvetica')
      .fontSize(7.8)
      .fillColor(COLOR_TEXT)
      .text(
        `Email do Vendedor   ${orcamento.vendedor_email || '—'}`,
        MARGIN_X + 375,
        pedidoStartY + 16,
        { width: 430, ellipsis: true, lineBreak: false },
      );

    let py = pedidoStartY + 28;
    const linhaPedido = (rotulo: string, valor: string, negrito = false) => {
      doc
        .font(negrito ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(7.5)
        .fillColor(COLOR_TEXT)
        .text(rotulo, MARGIN_X + 2, py, { width: 92, lineBreak: false });
      doc
        .font('Helvetica')
        .fontSize(7.5)
        .fillColor(COLOR_TEXT)
        .text(`: ${valor}`, MARGIN_X + 96, py, {
          width: CONTENT_W - 100,
          ellipsis: true,
          lineBreak: false,
        });
      py += 11.5;
    };

    linhaPedido('Prazo de Venda', orcamento.prazo_venda || '—');
    linhaPedido('Cidade de Entrega', orcamento.cidade_entrega || '—');
    linhaPedido('Transportadora', orcamento.transportadora || '—');
    linhaPedido('Tipo de Frete', orcamento.tipo_frete || '—');

    // Observação (pode quebrar até 2 linhas)
    const obsLimpa = (orcamento.observacao || '').replace(/\s+/g, ' ').trim();
    doc
      .font('Helvetica-Bold')
      .fontSize(7.5)
      .fillColor(COLOR_TEXT)
      .text('Observação do Pedido', MARGIN_X + 2, py, {
        width: 92,
        lineBreak: false,
      });
    doc
      .font('Helvetica')
      .fontSize(7.5)
      .fillColor(COLOR_TEXT)
      .text(`: ${obsLimpa}`, MARGIN_X + 96, py, {
        width: CONTENT_W - 100,
        height: 22,
        ellipsis: true,
      });

    const obsLinhas = obsLimpa.length > 130 ? 2 : 1;
    y = py + obsLinhas * 11 + 8;

    // ── 4. TOTAIS DO PEDIDO ──────────────────────────────────────────────────
    y = desenharFaixaSecao('TOTAIS DO PEDIDO', y) + 4;

    const totaisCols: { titulo: string; valor: string; destaque?: boolean }[] = [
      { titulo: 'Total de Itens', valor: String(orcamento.total_itens) },
      { titulo: 'Total de Peças', valor: formatarQtd(orcamento.total_pecas) },
      { titulo: 'Valor Produtos', valor: formatarValor(orcamento.valor_produtos) },
      { titulo: 'Valor Desconto', valor: formatarValor(orcamento.valor_desconto) },
      {
        titulo: 'Valor Com Desconto',
        valor: formatarValor(orcamento.valor_com_desconto),
      },
      { titulo: 'Valor Frete', valor: formatarValor(orcamento.valor_frete) },
      {
        titulo: 'Despesas Acessórias',
        valor: formatarValor(orcamento.despesas_acessorias),
      },
      { titulo: 'Valor ICMS ST', valor: formatarValor(orcamento.valor_icms_st) },
      {
        titulo: 'Valor Total do Pedido',
        valor: formatarValor(orcamento.valor_total),
        destaque: true,
      },
    ];

    const colTotW = CONTENT_W / totaisCols.length;
    totaisCols.forEach((col, i) => {
      const cx = MARGIN_X + i * colTotW;
      doc
        .font('Helvetica-Bold')
        .fontSize(7.3)
        .fillColor(col.destaque ? COLOR_RED : COLOR_TEXT)
        .text(col.titulo, cx, y, {
          width: colTotW,
          align: 'center',
          lineBreak: false,
        });
      doc
        .font(col.destaque ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(col.destaque ? 8.8 : 8)
        .fillColor(col.destaque ? COLOR_RED : COLOR_TEXT)
        .text(col.valor, cx, y + 11.5, {
          width: colTotW,
          align: 'center',
          lineBreak: false,
        });
    });

    y += 25;

    // ── 5. ITENS ─────────────────────────────────────────────────────────────
    y = desenharFaixaSecao('ITENS', y);

    // Definição exata das colunas (soma = 817.89 ≈ CONTENT_W)
    const cols = [
      { key: 'seq', label: 'Seq', w: 22, align: 'center' as const },
      { key: 'codprod', label: 'Código', w: 46, align: 'left' as const },
      { key: 'marca', label: 'Marca', w: 76, align: 'left' as const },
      { key: 'catalogo', label: 'Código Catálogo', w: 84, align: 'left' as const },
      { key: 'descr', label: 'Descrição Resumida', w: 222, align: 'left' as const },
      { key: 'un', label: 'Unidade', w: 34, align: 'center' as const },
      { key: 'qtd', label: 'Quantidade', w: 46, align: 'right' as const },
      { key: 'vlr', label: 'Valor', w: 56, align: 'right' as const },
      { key: 'desc', label: 'Valor Desc.', w: 54, align: 'right' as const },
      { key: 'vlrDesc', label: 'Valor c/ Desc.', w: 60, align: 'right' as const },
      { key: 'total', label: 'Valor Total', w: 64, align: 'right' as const },
      { key: 'img', label: '', w: CONTENT_W - 764, align: 'center' as const },
    ];

    const colX: number[] = [];
    let accX = MARGIN_X;
    for (const c of cols) {
      colX.push(accX);
      accX += c.w;
    }

    const desenharCabecalhoTabela = (startY: number): number => {
      const h = 15;
      doc
        .font('Helvetica-Bold')
        .fontSize(7.4)
        .fillColor(COLOR_TEXT);
      cols.forEach((c, i) => {
        if (!c.label) return;
        doc.text(c.label, colX[i] + 2, startY + 4, {
          width: c.w - 4,
          align: c.align,
          lineBreak: false,
        });
      });
      doc
        .save()
        .strokeColor('#222222')
        .lineWidth(0.7)
        .moveTo(MARGIN_X, startY + h)
        .lineTo(MARGIN_X + CONTENT_W, startY + h)
        .stroke()
        .restore();
      return startY + h + 2;
    };

    const abrirNovaPagina = (): number => {
      desenharRodape();
      doc.addPage({
        size: [PAGE_W, PAGE_H],
        margins: { top: MARGIN_TOP, bottom: 0, left: MARGIN_X, right: MARGIN_X },
      });
      return desenharCabecalhoTabela(MARGIN_TOP + 2);
    };

    y = desenharCabecalhoTabela(y);

    const ROW_H = 24.5;

    orcamento.itens.forEach((item, index) => {
      if (y + ROW_H > TABLE_MAX_Y) {
        y = abrirNovaPagina();
      }

      // Fundo alternado branco / creme suave (linhas pares com creme)
      if (index % 2 === 1) {
        doc
          .save()
          .fillColor(COLOR_CREAM)
          .rect(MARGIN_X, y, CONTENT_W - cols[11].w, ROW_H)
          .fill()
          .restore();
      }

      const rowTextY = y + 3.5;

      doc.font('Helvetica').fontSize(7.4).fillColor(COLOR_TEXT);
      doc.text(String(item.seq), colX[0] + 1, rowTextY, {
        width: cols[0].w - 2,
        align: 'center',
        lineBreak: false,
      });
      doc.text(String(item.codprod), colX[1] + 2, rowTextY, {
        width: cols[1].w - 4,
        ellipsis: true,
        lineBreak: false,
      });
      doc.text((item.marca || '').toUpperCase(), colX[2] + 2, rowTextY, {
        width: cols[2].w - 4,
        ellipsis: true,
        lineBreak: false,
      });
      doc.text(item.codigo_catalogo || '', colX[3] + 2, rowTextY, {
        width: cols[3].w - 4,
        ellipsis: true,
        lineBreak: false,
      });
      doc.text(item.descricao_resumida, colX[4] + 2, rowTextY, {
        width: cols[4].w - 4,
        ellipsis: true,
        lineBreak: false,
      });

      // Linha 2 em azul: descrição complementar / aplicação do veículo
      const sub = item.descricao_complementar?.trim();
      if (sub) {
        doc
          .font('Helvetica')
          .fontSize(5.7)
          .fillColor(COLOR_BLUE_DESC)
          .text(sub, colX[3] + 2, rowTextY + 11.5, {
            width: cols[3].w + cols[4].w + cols[5].w - 6,
            ellipsis: true,
            lineBreak: false,
          });
      }

      doc.font('Helvetica').fontSize(7.4).fillColor(COLOR_TEXT);
      doc.text(item.unidade, colX[5] + 2, rowTextY, {
        width: cols[5].w - 4,
        align: 'center',
        lineBreak: false,
      });
      doc.text(formatarQtd(item.quantidade), colX[6] + 2, rowTextY, {
        width: cols[6].w - 4,
        align: 'right',
        lineBreak: false,
      });
      doc.text(formatarValor(item.valor_unitario), colX[7] + 2, rowTextY, {
        width: cols[7].w - 4,
        align: 'right',
        lineBreak: false,
      });
      doc.text(formatarValor(item.valor_desconto), colX[8] + 2, rowTextY, {
        width: cols[8].w - 4,
        align: 'right',
        lineBreak: false,
      });
      doc.text(formatarValor(item.valor_com_desconto), colX[9] + 2, rowTextY, {
        width: cols[9].w - 4,
        align: 'right',
        lineBreak: false,
      });
      doc.text(formatarValor(item.valor_total), colX[10] + 2, rowTextY, {
        width: cols[10].w - 4,
        align: 'right',
        lineBreak: false,
      });

      // Miniatura do produto
      const imgBuf = miniaturas.get(item.codprod);
      if (imgBuf) {
        try {
          const boxW = cols[11].w - 8;
          const boxH = ROW_H - 3;
          doc.image(imgBuf, colX[11] + 4, y + 1.5, {
            fit: [boxW, boxH],
            align: 'center',
            valign: 'center',
          });
        } catch {
          // imagem corrompida/não suportada — segue sem quebrar o PDF
        }
      }

      y += ROW_H;
    });

    // ── 6. Barra TOTAL no final da tabela ────────────────────────────────────
    const TOTAL_BAR_H = 14;
    if (y + TOTAL_BAR_H > TABLE_MAX_Y) {
      y = abrirNovaPagina();
    }

    doc
      .save()
      .fillColor(COLOR_GRAY_BAR)
      .rect(MARGIN_X, y + 2, CONTENT_W, TOTAL_BAR_H)
      .fill();
    doc
      .font('Helvetica-Bold')
      .fontSize(7.8)
      .fillColor(COLOR_TEXT)
      .text('TOTAL', colX[4], y + 5.5, {
        width: cols[4].w,
        align: 'center',
        lineBreak: false,
      });
    doc.text(formatarQtd(orcamento.total_pecas), colX[6] + 2, y + 5.5, {
      width: cols[6].w - 4,
      align: 'right',
      lineBreak: false,
    });
    doc.text(formatarValor(orcamento.valor_com_desconto), colX[10] + 2, y + 5.5, {
      width: cols[10].w - 4,
      align: 'right',
      lineBreak: false,
    });
    doc.restore();

    // Rodapé da última página
    desenharRodape();

    doc.end();
  });
}

function formatarValor(valor: number): string {
  const num = Number.isFinite(valor) ? valor : 0;
  return num.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatarQtd(valor: number): string {
  const num = Number.isFinite(valor) ? valor : 0;
  if (Number.isInteger(num)) return String(num);
  return num.toLocaleString('pt-BR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

function formatarData(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

function formatarDocumento(doc?: string | null): string {
  if (!doc) return '';
  const digits = doc.replace(/\D/g, '');
  if (digits.length === 14) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
  }
  if (digits.length === 11) {
    return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
  }
  return doc;
}

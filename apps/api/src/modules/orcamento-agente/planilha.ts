import { BadRequestException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';

export const LINHAS_MAXIMAS = 2000;

/**
 * Linhas de texto de uma planilha (.xlsx ou .csv) ou de um Word (.docx), uma
 * por linha não vazia, com as células juntas por " | ". O modelo lê do mesmo
 * jeito que o texto colado: não importa em que coluna o cliente pôs código e
 * quantidade.
 */
export async function linhasDaPlanilha(arquivo: {
  originalname: string;
  buffer: Buffer;
}): Promise<string[]> {
  const nome = arquivo.originalname.toLowerCase();

  if (nome.endsWith('.csv') || nome.endsWith('.txt')) {
    return linhasDoTexto(arquivo.buffer.toString('utf8')).map((l) =>
      l.split(/[;\t]/).map((c) => c.trim()).filter(Boolean).join(' | '),
    );
  }

  if (nome.endsWith('.docx')) return linhasDoWord(arquivo.buffer);

  if (!nome.endsWith('.xlsx')) {
    throw new BadRequestException('Envie o pedido em .xlsx, .csv ou .docx.');
  }

  const livro = new ExcelJS.Workbook();
  try {
    await livro.xlsx.load(arquivo.buffer as any);
  } catch {
    throw new BadRequestException('Não foi possível ler a planilha.');
  }

  const linhas: string[] = [];
  livro.eachSheet((aba) => {
    aba.eachRow((linha) => {
      const celulas = (linha.values as unknown[])
        .slice(1)
        .map((v) => textoDaCelula(v))
        .filter(Boolean);
      if (celulas.length > 0) linhas.push(celulas.join(' | '));
    });
  });
  return linhas;
}

/**
 * Word: cada linha de tabela vira uma linha (células por " | "), e cada
 * parágrafo fora de tabela, outra. A cotação costuma vir numa tabela com
 * código, descrição e quantidade em colunas.
 */
async function linhasDoWord(buffer: Buffer): Promise<string[]> {
  let xml: string | undefined;
  try {
    xml = await (await JSZip.loadAsync(buffer)).file('word/document.xml')?.async('string');
  } catch {
    // Cai no erro abaixo.
  }
  if (!xml) throw new BadRequestException('Não foi possível ler o documento.');

  const linhas: string[] = [];
  // Tabela inteira ou parágrafo solto, na ordem do documento.
  for (const [bloco] of xml.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>|<w:p[ >][\s\S]*?<\/w:p>/g)) {
    if (bloco.startsWith('<w:tbl>')) {
      for (const [linha] of bloco.matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)) {
        const celulas = [...linha.matchAll(/<w:tc[ >][\s\S]*?<\/w:tc>/g)]
          .map(([c]) => textoDoXml(c))
          .filter(Boolean);
        if (celulas.length > 0) linhas.push(celulas.join(' | '));
      }
    } else {
      const texto = textoDoXml(bloco);
      if (texto) linhas.push(texto);
    }
  }
  return linhas;
}

/** O texto de um pedaço do document.xml: os <w:t>, com tab e quebra como espaço. */
function textoDoXml(xml: string): string {
  return xml
    .replace(/<w:(tab|br)\/>/g, '<w:t> </w:t>')
    .match(/<w:t(?: [^>]*)?>[^<]*<\/w:t>/g)
    ?.map((t) => t.replace(/<[^>]+>/g, ''))
    .join('')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim() ?? '';
}

/** Linhas não vazias de um texto colado. */
export function linhasDoTexto(texto: string): string[] {
  return texto
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

/** Fórmula vale o resultado; texto rico, o texto. */
function textoDaCelula(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    const o = v as any;
    if ('result' in o) return textoDaCelula(o.result);
    if (Array.isArray(o.richText)) {
      return o.richText.map((r: any) => r.text).join('').trim();
    }
    if ('text' in o) return String(o.text).trim();
    return '';
  }
  return String(v).trim();
}

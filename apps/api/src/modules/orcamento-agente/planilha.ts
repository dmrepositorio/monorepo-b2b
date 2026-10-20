import { BadRequestException } from '@nestjs/common';
import ExcelJS from 'exceljs';

export const LINHAS_MAXIMAS = 2000;

/**
 * Linhas de texto de uma planilha (.xlsx ou .csv), uma por linha não vazia,
 * com as células juntas por " | ". O modelo lê do mesmo jeito que o texto
 * colado: não importa em que coluna o cliente pôs código e quantidade.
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

  if (!nome.endsWith('.xlsx')) {
    throw new BadRequestException('Envie a planilha em .xlsx ou .csv.');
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

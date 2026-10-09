import type { Aplicacao } from './types';

const VAZIO: Aplicacao = {
  montadora: null,
  veiculo: null,
  motor: null,
  modeloMotor: null,
  valvulas: null,
  combustivel: null,
  turbo: null,
  anoInicial: null,
  anoFinal: null,
};

function texto(valor: string | undefined): string | null {
  const t = valor?.trim();
  return t ? t : null;
}

/**
 * Parseia `caracteristicas` do ERP.
 *
 * Um registro por linha, separado por `\r` (também aceita `\n` para não
 * perder linha se o texto vier normalizado). Formato medido em 88,2% dos
 * produtos ativos:
 *
 *   MONTADORA / VEÍCULO / MOTOR: x / MODELO DO MOTOR: y / N VALVULAS /
 *   COMBUSTÍVEL: z / [TURBO /] ANO A ANO  *
 *
 * Campo que não bater vira `null`. A linha inteira continua — descartar
 * esconderia aplicação que o cliente precisa ver, mesmo incompleta.
 */
export function parseAplicacoes(
  caracteristicas: string | null | undefined,
): Aplicacao[] {
  if (!caracteristicas?.trim()) return [];

  return caracteristicas
    .split(/\r\n|\r|\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map(parseLinha);
}

export function parseLinha(linha: string): Aplicacao {
  const limpa = linha.replace(/\s*\*\s*$/, '').trim();
  if (!limpa) return { ...VAZIO };

  const partes = limpa.split(/\s*\/\s*/).map((p) => p.trim());
  const out: Aplicacao = {
    ...VAZIO,
    montadora: texto(partes[0]),
    veiculo: texto(partes[1]),
  };

  for (let i = 2; i < partes.length; i++) {
    const p = partes[i];
    if (!p) continue;

    const motor = p.match(/^MOTOR:\s*(.*)$/i);
    if (motor) {
      out.motor = texto(motor[1]);
      continue;
    }

    const modelo = p.match(/^MODELO DO MOTOR:\s*(.*)$/i);
    if (modelo) {
      out.modeloMotor = texto(modelo[1]);
      continue;
    }

    const combustivel = p.match(/^COMBUST[IÍ]VEL:\s*(.*)$/i);
    if (combustivel) {
      out.combustivel = texto(combustivel[1]);
      continue;
    }

    if (/^TURBO$/i.test(p)) {
      out.turbo = true;
      continue;
    }

    if (/VALVULAS|VÁLVULAS/i.test(p)) {
      out.valvulas = p;
      continue;
    }

    const anos = p.match(/(\d{4})\s*A\s*(\d{4})/i);
    if (anos) {
      out.anoInicial = Number(anos[1]);
      out.anoFinal = Number(anos[2]);
      continue;
    }
  }

  return out;
}

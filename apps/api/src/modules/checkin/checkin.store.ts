import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { Checkin } from '../sankhya/sankhya.repository';

/** Fuso das datas mostradas: o app e o painel leem a hora "de parede". */
const FUSO = process.env.FUSO_HORARIO || 'America/Sao_Paulo';

export type CheckinComVendedor = Checkin & { nomevend?: string | null };

export type NovoCheckin = {
  codparc: number;
  nomeparc: string | null;
  cliente_cnpj: string | null;
  codvend: number;
  nomevend: string | null;
  registrado_em: Date;
  latitude: number;
  longitude: number;
  latitude_cliente: number | null;
  longitude_cliente: number | null;
  distancia_metros: number | null;
  justificativa: string | null;
};

export type FiltroCheckins = {
  codvend?: number;
  /** AAAA-MM-DD, no fuso local. */
  de?: string;
  ate?: string;
  cliente?: string;
  vendedor?: string;
};

type Linha = Prisma.checkinsGetPayload<Record<string, never>>;

/**
 * Check-ins gravados no próprio B2B (tabela `checkins`).
 *
 * Devolve no mesmo formato que a consulta antiga da AD_CHECKINB2B devolvia
 * (`Checkin`), para o app, o painel e a planilha não mudarem: data como
 * AAAA-MM-DDTHH:MM:SS no fuso local, distância em km e coordenadas como texto.
 */
@Injectable()
export class CheckinStore {
  constructor(private readonly prisma: PrismaService) {}

  async criar(dados: NovoCheckin): Promise<number> {
    const linha = await this.prisma.checkins.create({ data: dados, select: { codchk: true } });
    return linha.codchk;
  }

  async doVendedor(codvend: number, limit = 200): Promise<CheckinComVendedor[]> {
    const linhas = await this.prisma.checkins.findMany({
      where: { codvend },
      orderBy: [{ registrado_em: 'desc' }, { codchk: 'desc' }],
      take: teto(limit, 200),
    });
    return linhas.map(paraCheckin);
  }

  /** Data do último check-in do vendedor em cada cliente. */
  async ultimoPorCliente(codvend: number): Promise<Map<number, Date>> {
    const grupos = await this.prisma.checkins.groupBy({
      by: ['codparc'],
      where: { codvend },
      _max: { registrado_em: true },
    });
    const mapa = new Map<number, Date>();
    for (const g of grupos) if (g._max.registrado_em) mapa.set(g.codparc, g._max.registrado_em);
    return mapa;
  }

  async pagina(
    filtro: FiltroCheckins & { page?: number; limit?: number },
  ): Promise<{ items: CheckinComVendedor[]; total: number }> {
    const limit = teto(filtro.limit ?? 50, 50);
    const page = Math.max(filtro.page ?? 1, 1);
    const where = this.onde(filtro);
    const [total, linhas] = await Promise.all([
      this.prisma.checkins.count({ where }),
      this.prisma.checkins.findMany({
        where,
        orderBy: [{ registrado_em: 'desc' }, { codchk: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return { items: linhas.map(paraCheckin), total };
  }

  async todos(filtro: FiltroCheckins): Promise<CheckinComVendedor[]> {
    const linhas = await this.prisma.checkins.findMany({
      where: this.onde(filtro),
      orderBy: [{ registrado_em: 'desc' }, { codchk: 'desc' }],
    });
    return linhas.map(paraCheckin);
  }

  /** GPS do vendedor nas últimas 30 visitas ao cliente, para achar o endereço real. */
  async gpsDasVisitas(
    codparc: number,
  ): Promise<{ lat: string | null; lng: string | null; dia: string | null }[]> {
    const linhas = await this.prisma.checkins.findMany({
      where: { codparc },
      orderBy: { registrado_em: 'desc' },
      take: 30,
      select: { latitude: true, longitude: true, registrado_em: true },
    });
    return linhas.map((l) => ({
      lat: l.latitude.toString(),
      lng: l.longitude.toString(),
      dia: isoLocal(l.registrado_em).slice(0, 10),
    }));
  }

  private onde(f: FiltroCheckins): Prisma.checkinsWhereInput {
    const e: Prisma.checkinsWhereInput[] = [];
    if (f.codvend) e.push({ codvend: f.codvend });

    const de = f.de && /^\d{4}-\d{2}-\d{2}$/.test(f.de) ? inicioDoDia(f.de) : null;
    // O `ate` inclui o próprio dia escolhido.
    const ate = f.ate && /^\d{4}-\d{2}-\d{2}$/.test(f.ate) ? inicioDoDia(f.ate, 1) : null;
    if (de || ate) {
      e.push({ registrado_em: { ...(de ? { gte: de } : {}), ...(ate ? { lt: ate } : {}) } });
    }

    const cliente = f.cliente?.trim();
    if (cliente) {
      const ou: Prisma.checkinsWhereInput[] = [
        { nomeparc: { contains: cliente, mode: 'insensitive' } },
      ];
      if (/^\d{1,9}$/.test(cliente)) ou.push({ codparc: Number(cliente) });
      const digitos = cliente.replace(/\D/g, '');
      if (digitos.length >= 4) ou.push({ cliente_cnpj: { contains: digitos } });
      e.push({ OR: ou });
    }

    const vendedor = f.vendedor?.trim();
    if (vendedor) {
      const ou: Prisma.checkinsWhereInput[] = [
        { nomevend: { contains: vendedor, mode: 'insensitive' } },
      ];
      if (/^\d{1,9}$/.test(vendedor)) ou.push({ codvend: Number(vendedor) });
      e.push({ OR: ou });
    }

    return e.length ? { AND: e } : {};
  }
}

function teto(limit: number, padrao: number): number {
  const n = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : padrao;
  return Math.min(n, 1000);
}

function paraCheckin(l: Linha): CheckinComVendedor {
  return {
    codchk: l.codchk,
    dhchk: isoLocal(l.registrado_em),
    codparc: l.codparc,
    codvend: l.codvend,
    numlat: l.latitude.toString(),
    numlong: l.longitude.toString(),
    numlatparc: l.latitude_cliente?.toString() ?? null,
    numlongparc: l.longitude_cliente?.toString() ?? null,
    distancia: l.distancia_metros === null ? null : l.distancia_metros / 1000,
    justif: l.justificativa,
    nomeparc: l.nomeparc,
    nomevend: l.nomevend,
  };
}

/** `2026-12-15T10:30:00`, hora de parede no fuso local, sem deslocamento. */
export function isoLocal(d: Date, fuso = FUSO): string {
  const p = partes(d, fuso);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
}

/** Meia-noite local de AAAA-MM-DD (mais `dias`), como instante UTC. */
export function inicioDoDia(ymd: string, dias = 0, fuso = FUSO): Date {
  const base = new Date(`${ymd}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() + dias);
  const p = partes(base, fuso);
  const parede = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return new Date(base.getTime() - (parede - base.getTime()));
}

function partes(d: Date, fuso: string): Record<string, string> {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: fuso,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  return Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
}

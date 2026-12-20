import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CatalogoErpService, MedidasProdutoErp, idsValidos } from './catalogo-erp.service';
import { normalizar } from './normalizar';

export type FiltroSemPeso = 'sem_peso' | 'sem_medidas';

export type ProdutoSemPeso = {
  codprod: number;
  descrprod: string | null;
  referencia: string | null;
  marca: string | null;
  codgrupoprod: number | null;
  grupo: string | null;
  pesobruto: number | null;
  pesoliq: number | null;
  altura: number | null;
  largura: number | null;
  espessura: number | null;
};

export type ResumoSemPeso = {
  /** Produtos do espelho já lidos com peso e medidas. */
  lidos: number;
  /** Ainda sem leitura (esperam a próxima sincronização). */
  pendentes: number;
  sem_peso: number;
  sem_medidas: number;
  total: number;
  pagina: number;
  por_pagina: number;
  itens: ProdutoSemPeso[];
};

const dec = (v: Prisma.Decimal | null): number | null => (v == null ? null : Number(v));

/**
 * Peso e medidas dos produtos para o frete, e a lista "Produtos sem peso"
 * do painel. Lê do espelho (`erp_produtos`, migração 054); o que não está
 * no espelho (ou ainda não foi lido com peso) vem do ERP pela API Gateway.
 */
@Injectable()
export class MedidasProdutosService {
  private readonly log = new Logger(MedidasProdutosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly erp: CatalogoErpService,
  ) {}

  async medidas(codprods: number[]): Promise<MedidasProdutoErp[]> {
    const ids = idsValidos(codprods);
    if (!ids.length) return [];
    const linhas = await this.prisma.erp_produtos.findMany({
      where: { codprod: { in: ids }, medidas_lidas: true },
      select: {
        codprod: true,
        codgrupoprod: true,
        pesobruto: true,
        pesoliq: true,
        altura: true,
        largura: true,
        espessura: true,
      },
    });
    const res: MedidasProdutoErp[] = linhas.map((l) => ({
      codprod: l.codprod,
      codgrupoprod: l.codgrupoprod,
      pesobruto: dec(l.pesobruto),
      pesoliq: dec(l.pesoliq),
      altura: dec(l.altura),
      largura: dec(l.largura),
      espessura: dec(l.espessura),
    }));
    const achados = new Set(res.map((r) => r.codprod));
    const faltam = ids.filter((c) => !achados.has(c));
    if (faltam.length) res.push(...(await this.erp.medidas(faltam)));
    return res;
  }

  /** Página da tela "Produtos sem peso", com os totais. */
  async semPeso(p: {
    filtro?: FiltroSemPeso;
    grupo?: number;
    busca?: string;
    pagina?: number;
    porPagina?: number;
  }): Promise<ResumoSemPeso> {
    const filtro = p.filtro ?? 'sem_peso';
    const porPagina = Math.min(Math.max(p.porPagina ?? 50, 1), 20000);
    const pagina = Math.max(p.pagina ?? 1, 1);
    const condicoes: Prisma.Sql[] = [Prisma.sql`medidas_lidas`];
    condicoes.push(
      filtro === 'sem_peso'
        ? Prisma.sql`pesobruto IS NULL`
        : Prisma.sql`pesobruto IS NOT NULL AND (altura IS NULL OR largura IS NULL OR espessura IS NULL)`,
    );
    if (p.grupo) condicoes.push(Prisma.sql`codgrupoprod = ${p.grupo}`);
    const termo = normalizar(p.busca ?? '').trim();
    if (termo) {
      const cod = /^\d+$/.test(termo) ? Number(termo) : null;
      condicoes.push(
        cod != null
          ? Prisma.sql`(codprod = ${cod} OR busca LIKE ${`%${termo}%`})`
          : Prisma.sql`busca LIKE ${`%${termo}%`}`,
      );
    }
    const onde = Prisma.join(condicoes, ' AND ');

    const [contagem] = await this.prisma.$queryRaw<
      { lidos: bigint; pendentes: bigint; sem_peso: bigint; sem_medidas: bigint }[]
    >`
      SELECT
        COUNT(*) FILTER (WHERE medidas_lidas) AS lidos,
        COUNT(*) FILTER (WHERE NOT medidas_lidas) AS pendentes,
        COUNT(*) FILTER (WHERE medidas_lidas AND pesobruto IS NULL) AS sem_peso,
        COUNT(*) FILTER (WHERE medidas_lidas AND pesobruto IS NOT NULL
          AND (altura IS NULL OR largura IS NULL OR espessura IS NULL)) AS sem_medidas
      FROM erp_produtos`;
    const [{ total }] = await this.prisma.$queryRaw<{ total: bigint }[]>`
      SELECT COUNT(*) AS total FROM erp_produtos WHERE ${onde}`;
    const linhas = await this.prisma.$queryRaw<
      {
        codprod: number;
        descrprod: string | null;
        referencia: string | null;
        marca: string | null;
        codgrupoprod: number | null;
        pesobruto: Prisma.Decimal | null;
        pesoliq: Prisma.Decimal | null;
        altura: Prisma.Decimal | null;
        largura: Prisma.Decimal | null;
        espessura: Prisma.Decimal | null;
      }[]
    >`
      SELECT codprod, descrprod, referencia, marca, codgrupoprod, pesobruto, pesoliq,
             altura, largura, espessura
      FROM erp_produtos WHERE ${onde}
      ORDER BY codgrupoprod NULLS LAST, descr_norm, codprod
      LIMIT ${porPagina} OFFSET ${(pagina - 1) * porPagina}`;

    // Nome do grupo é conveniência: sem ele a tela mostra o código.
    const grupos = await this.erp
      .nomesDosGrupos(linhas.map((l) => l.codgrupoprod ?? 0))
      .catch((e: Error) => {
        this.log.warn(`Produtos sem peso: nomes dos grupos falharam: ${e.message}`);
        return new Map<number, string>();
      });

    return {
      lidos: Number(contagem.lidos),
      pendentes: Number(contagem.pendentes),
      sem_peso: Number(contagem.sem_peso),
      sem_medidas: Number(contagem.sem_medidas),
      total: Number(total),
      pagina,
      por_pagina: porPagina,
      itens: linhas.map((l) => ({
        codprod: l.codprod,
        descrprod: l.descrprod,
        referencia: l.referencia,
        marca: l.marca,
        codgrupoprod: l.codgrupoprod,
        grupo: l.codgrupoprod != null ? (grupos.get(l.codgrupoprod) ?? null) : null,
        pesobruto: dec(l.pesobruto),
        pesoliq: dec(l.pesoliq),
        altura: dec(l.altura),
        largura: dec(l.largura),
        espessura: dec(l.espessura),
      })),
    };
  }
}

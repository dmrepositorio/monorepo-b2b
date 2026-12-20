import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CatalogoErpService, MedidasProdutoErp, idsValidos } from './catalogo-erp.service';
import { normalizar } from './normalizar';
import { DatasetSaveService } from '../erp-gateway/dataset-save.service';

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

/** Campos que o painel grava no cadastro do produto (TGFPRO). */
export const CAMPOS_MEDIDA = ['pesobruto', 'pesoliq', 'altura', 'largura', 'espessura'] as const;
export type CampoMedida = (typeof CAMPOS_MEDIDA)[number];
export type ValoresMedida = Partial<Record<CampoMedida, number | null>>;

const COLUNA_ERP: Record<CampoMedida, string> = {
  pesobruto: 'PESOBRUTO',
  pesoliq: 'PESOLIQ',
  altura: 'ALTURA',
  largura: 'LARGURA',
  espessura: 'ESPESSURA',
};

/** Peso em kg; medidas em mm, como no cadastro do ERP. */
const LIMITE: Record<CampoMedida, number> = {
  pesobruto: 50_000,
  pesoliq: 50_000,
  altura: 100_000,
  largura: 100_000,
  espessura: 100_000,
};

const NOME: Record<CampoMedida, string> = {
  pesobruto: 'Peso bruto',
  pesoliq: 'Peso líquido',
  altura: 'Altura',
  largura: 'Largura',
  espessura: 'Espessura',
};

/** Mesma precisão da coluna do espelho (4 casas). */
const igual = (a: number | null | undefined, b: number | null | undefined) =>
  Math.round((a ?? 0) * 10_000) === Math.round((b ?? 0) * 10_000);

export type QuemGrava = { id: number | null; nome: string };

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
    private readonly ds?: DatasetSaveService,
  ) {}

  /**
   * Grava peso e medidas no cadastro do produto do ERP (DatasetSP.save) e
   * atualiza o espelho na hora. O ERP continua dono do dado: se o produto
   * mudou no ERP desde que a tela leu (`anteriores`), recusa com 409 e os
   * valores atuais, sem gravar por cima. Cada alteração fica registrada.
   */
  async gravar(
    codprod: number,
    p: { valores: ValoresMedida; anteriores: ValoresMedida },
    quem: QuemGrava,
  ) {
    if (!Number.isInteger(codprod) || codprod <= 0) {
      throw new BadRequestException('Produto inválido.');
    }
    if (!this.ds?.disponivel) {
      throw new BadRequestException('API Gateway do Sankhya não configurada.');
    }
    const campos = CAMPOS_MEDIDA.filter((c) => p.valores?.[c] !== undefined);
    if (!campos.length) throw new BadRequestException('Informe ao menos um valor.');
    for (const c of campos) {
      const v = p.valores[c];
      if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > LIMITE[c]) {
        throw new BadRequestException(
          `${NOME[c]}: informe um número maior que zero e até ${LIMITE[c].toLocaleString('pt-BR')}.`,
        );
      }
      if (!p.anteriores || !(c in p.anteriores)) {
        throw new BadRequestException(`${NOME[c]}: falta o valor que a tela mostrava.`);
      }
    }

    const [atual] = await this.erp.medidas([codprod]);
    if (!atual) throw new NotFoundException(`Produto ${codprod} não existe no ERP.`);

    const mudaram = campos.filter((c) => !igual(p.anteriores[c], atual[c]));
    if (mudaram.length) {
      // O espelho estava velho: atualiza para a tela mostrar o que está no ERP.
      await this.atualizarEspelho(codprod, atual);
      throw new ConflictException({
        message:
          `O produto ${codprod} foi alterado no Sankhya depois que a tela foi aberta` +
          `. Agora no Sankhya: ${mudaram
            .map((c) => `${NOME[c]} ${atual[c] == null ? 'vazio' : String(atual[c]).replace('.', ',')}`)
            .join(', ')}. Feche e abra o produto de novo para conferir.`,
        atual,
      });
    }

    const finais = { ...atual, ...p.valores };
    if (finais.pesoliq != null && finais.pesobruto != null && finais.pesoliq > finais.pesobruto) {
      throw new BadRequestException('Peso líquido não pode ser maior que o peso bruto.');
    }

    const alterar = campos.filter((c) => !igual(p.valores[c], atual[c]));
    if (!alterar.length) return { alterado: false, produto: atual };

    await this.ds.alterar(
      'Produto',
      { CODPROD: codprod },
      Object.fromEntries(alterar.map((c) => [COLUNA_ERP[c], String(p.valores[c])])),
    );

    const [depois] = await this.erp.medidas([codprod]);
    const divergem = alterar.filter((c) => !igual(depois?.[c], p.valores[c]));
    const antes = Object.fromEntries(alterar.map((c) => [c, atual[c] ?? null]));
    const gravado = Object.fromEntries(alterar.map((c) => [c, depois?.[c] ?? null]));
    await this.prisma.produto_medidas_log.create({
      data: { codprod, user_id: quem.id ?? null, usuario: quem.nome, antes, depois: gravado },
    });
    if (depois) await this.atualizarEspelho(codprod, depois);
    if (divergem.length) {
      this.log.error(
        `Produto ${codprod}: o ERP gravou ${JSON.stringify(gravado)}, pedido ${JSON.stringify(p.valores)}`,
      );
      throw new BadGatewayException(
        `O Sankhya gravou um valor diferente do enviado em ${divergem.map((c) => NOME[c]).join(', ')}. Confira o cadastro.`,
      );
    }
    this.log.log(`Produto ${codprod}: ${JSON.stringify(antes)} -> ${JSON.stringify(gravado)} por ${quem.nome}`);
    return { alterado: true, produto: depois };
  }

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

  private async atualizarEspelho(codprod: number, m: MedidasProdutoErp) {
    await this.prisma.erp_produtos.updateMany({
      where: { codprod },
      data: {
        pesobruto: m.pesobruto,
        pesoliq: m.pesoliq,
        altura: m.altura,
        largura: m.largura,
        espessura: m.espessura,
        medidas_lidas: true,
      },
    });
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

import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { StorageService } from '../checkin/storage.service';
import { STORAGE_FICHA } from './admin-panel.service';
import { ListAdminFichasDto } from './dto/admin.dto';
import { onlyDigits } from '../../common/utils/documento.util';
import { diaSeguinte } from '../../common/utils/periodo.util';

/**
 * Fichas de visita (#60): o cadastro que o vendedor levanta em campo pelo app.
 * A lista vem enxuta (sem as fotos, só a contagem); o detalhe traz as fotos.
 */
@Injectable()
export class AdminFichasService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE_FICHA) private readonly storage: StorageService,
  ) {}

  async fichas(filtro: ListAdminFichasDto) {
    const cnpj = filtro.cnpj ? onlyDigits(filtro.cnpj) : undefined;

    const registros = await this.prisma.visit_registrations.findMany({
      where: {
        ...(filtro.seller_code ? { seller_code: filtro.seller_code } : {}),
        ...(cnpj ? { cnpj: { startsWith: cnpj } } : {}),
        ...(filtro.de || filtro.ate
          ? {
              created_at: {
                ...(filtro.de ? { gte: new Date(`${filtro.de}T00:00:00`) } : {}),
                ...(filtro.ate ? { lt: diaSeguinte(filtro.ate) } : {}),
              },
            }
          : {}),
      },
      orderBy: { created_at: 'desc' },
      take: filtro.limit ?? 100,
      // Lista não monta as fotos (seria uma ida ao storage por foto, por linha):
      // traz só a contagem. As fotos ficam no detalhe (ficha/:id).
      include: { _count: { select: { fotos: true } } },
    });

    return registros.map((r) => this.resumo(r));
  }

  async ficha(id: number) {
    const registro = await this.prisma.visit_registrations.findUnique({
      where: { id },
      include: { fotos: true },
    });

    if (!registro) throw new NotFoundException('Ficha não encontrada');

    return this.detalhe(registro);
  }

  /** Linha da lista: dados da ficha e a contagem de fotos, sem as fotos. */
  private resumo(r: {
    id: bigint;
    seller_code: number;
    seller_name: string;
    codigo_cliente: string;
    regiao: string;
    cidade: string;
    cnpj: string;
    created_at: Date;
    _count: { fotos: number };
  }) {
    return {
      id: Number(r.id),
      vendedor: { codvend: r.seller_code, nome: r.seller_name },
      codigo_cliente: r.codigo_cliente,
      regiao: r.regiao,
      cidade: r.cidade,
      cnpj: r.cnpj,
      created_at: r.created_at.toISOString(),
      fotos_count: r._count.fotos,
    };
  }

  private async detalhe(r: {
    id: bigint;
    seller_code: number;
    seller_name: string;
    codigo_cliente: string;
    regiao: string;
    cidade: string;
    cnpj: string;
    telefone_fixo: string;
    celular: string;
    email: string;
    responsavel_financeiro: string;
    tipo_cadastro: string;
    contrato_social: boolean;
    observacoes: string;
    created_at: Date;
    fotos: { id: bigint; object_key: string; mime: string; bytes: number }[];
  }) {
    return {
      id: Number(r.id),
      vendedor: { codvend: r.seller_code, nome: r.seller_name },
      codigo_cliente: r.codigo_cliente,
      regiao: r.regiao,
      cidade: r.cidade,
      cnpj: r.cnpj,
      telefone_fixo: r.telefone_fixo,
      celular: r.celular,
      email: r.email,
      responsavel_financeiro: r.responsavel_financeiro,
      tipo_cadastro: r.tipo_cadastro,
      contrato_social: r.contrato_social,
      observacoes: r.observacoes,
      created_at: r.created_at.toISOString(),
      fotos: await Promise.all(
        r.fotos.map(async (f) => ({
          id: Number(f.id),
          url: await this.storage.url(f.object_key),
          mime: f.mime,
          bytes: f.bytes,
        })),
      ),
    };
  }
}

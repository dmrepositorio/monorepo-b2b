import { Injectable, Logger, Optional } from '@nestjs/common';
import { ClientesErpService } from '../erp-gateway/clientes-erp.service';
import { PrismaService } from '../../prisma/prisma.service';
import { SankhyaRepository } from '../sankhya/sankhya.repository';
import { CreateCheckoutDto } from './dto/checkout.dto';

/**
 * Check-out de visita do vendedor.
 *
 * Salva apenas no Postgres local (sem gravar no ERP Sankhya), guardando o
 * snapshot dos dados do cliente e do vendedor junto com data/hora e relato
 * livre (até 1.000 caracteres).
 */
@Injectable()
export class CheckoutService {
  private readonly logger = new Logger(CheckoutService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly repo: SankhyaRepository,
    @Optional() private readonly clientesErp?: ClientesErpService,
  ) {}

  async registrar(
    dto: CreateCheckoutDto & { codvend: number },
    nomeVendedorSessao?: string,
  ) {
    const [cliente, nomeVendErp] = await Promise.all([
      this.buscarDadosCliente(dto.codparc),
      this.buscarNomeVendedor(dto.codvend),
    ]);

    const dataBruta = dto.registrado_em ? new Date(dto.registrado_em) : new Date();
    const registradoEm = Number.isNaN(dataBruta.getTime()) ? new Date() : dataBruta;
    const observacao = (dto.observacao ?? '').trim().slice(0, 1000);

    const salvo = await this.prisma.checkouts.create({
      data: {
        codparc: dto.codparc,
        nomeparc: cliente?.nomeparc ?? null,
        cliente_cnpj: cliente?.cnpj ?? null,
        cliente_cidade: cliente?.cidade ?? null,
        codvend: dto.codvend,
        nomevend: nomeVendErp ?? nomeVendedorSessao?.trim() ?? null,
        registrado_em: registradoEm,
        observacao,
      },
    });

    return this.format(salvo);
  }

  async doVendedor(codvend: number, limit = 200) {
    const teto = Math.min(Math.max(limit || 200, 1), 1000);
    const linhas = await this.prisma.checkouts.findMany({
      where: { codvend },
      orderBy: [{ registrado_em: 'desc' }, { id: 'desc' }],
      take: teto,
    });

    return linhas.map((c) => this.format(c));
  }

  private async buscarDadosCliente(codparc: number) {
    try {
      return this.clientesErp?.emUso()
        ? await this.clientesErp.resumo(codparc)
        : await this.repo.findClienteResumoCheckout(codparc);
    } catch (erro: any) {
      this.logger.warn(
        `Não foi possível ler dados do cliente ${codparc} no ERP: ${erro?.message ?? erro}`,
      );
      return null;
    }
  }

  private async buscarNomeVendedor(codvend: number) {
    try {
      return this.clientesErp?.emUso()
        ? await this.clientesErp.apelidoVendedor(codvend)
        : await this.repo.findApelidoVendedor(codvend);
    } catch (erro: any) {
      this.logger.warn(
        `Não foi possível ler apelido do vendedor ${codvend} no ERP: ${erro?.message ?? erro}`,
      );
      return null;
    }
  }

  private format(c: {
    id: bigint;
    codparc: number;
    nomeparc: string | null;
    cliente_cnpj: string | null;
    cliente_cidade: string | null;
    codvend: number;
    nomevend: string | null;
    registrado_em: Date;
    observacao: string;
  }) {
    return {
      id: Number(c.id),
      codparc: c.codparc,
      nomeparc: c.nomeparc,
      cliente_cnpj: c.cliente_cnpj,
      cliente_cidade: c.cliente_cidade,
      codvend: c.codvend,
      nomevend: c.nomevend,
      registrado_em: c.registrado_em.toISOString(),
      observacao: c.observacao,
    };
  }
}

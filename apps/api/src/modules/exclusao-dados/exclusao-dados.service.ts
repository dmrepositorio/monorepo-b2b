import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { isCnpj, onlyDigits } from '../../common/utils/documento.util';

@Injectable()
export class ExclusaoDadosService {
  constructor(private readonly prisma: PrismaService) {}

  async solicitar(dados: { cnpj: string; email: string; responsavel: string }) {
    const cnpj = onlyDigits(dados.cnpj);

    if (!isCnpj(cnpj)) {
      throw new BadRequestException({ cnpj: ['CNPJ inválido'] });
    }

    await this.prisma.exclusao_dados.create({
      data: {
        cnpj,
        email: dados.email.trim().toLowerCase(),
        responsavel: dados.responsavel.trim(),
      },
    });

    return { registrado: true };
  }

  async listar() {
    const linhas = await this.prisma.exclusao_dados.findMany({
      orderBy: { created_at: 'desc' },
      take: 500,
    });

    return linhas.map((l) => this.format(l));
  }

  async concluir(id: number) {
    const linha = await this.prisma.exclusao_dados.findUnique({ where: { id } });
    if (!linha) throw new NotFoundException('Pedido não encontrado');

    const atualizada = linha.concluido_em
      ? linha
      : await this.prisma.exclusao_dados.update({
          where: { id },
          data: { concluido_em: new Date() },
        });

    return this.format(atualizada);
  }

  private format(l: {
    id: bigint;
    cnpj: string;
    email: string;
    responsavel: string;
    concluido_em: Date | null;
    created_at: Date;
  }) {
    return {
      id: Number(l.id),
      cnpj: l.cnpj,
      email: l.email,
      responsavel: l.responsavel,
      concluido_em: l.concluido_em,
      created_at: l.created_at,
    };
  }
}

import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Favorito de produto — o coração na Pesquisa e na PDP.
 *
 * Mora no Postgres local: o Sankhya não tem tabela para isso, e o favorito
 * não é dado de negócio do ERP. Só guarda o `codprod`; quem monta a tela já
 * tem o produto.
 */
@Injectable()
export class FavoriteService {
  constructor(private readonly prisma: PrismaService) {}

  /** Os códigos que este usuário marcou, do mais recente para o mais antigo. */
  async listar(userId: number): Promise<{ favoritos: number[] }> {
    const linhas = await this.prisma.product_favorites.findMany({
      where: { user_id: userId },
      select: { codprod: true },
      orderBy: { created_at: 'desc' },
    });

    return { favoritos: linhas.map((l) => l.codprod) };
  }

  /**
   * Marca. Upsert porque o coração na lista dispara de novo no toque
   * repetido (rede lenta, duplo clique) e a unique já impede a segunda linha.
   */
  async marcar(userId: number, codprod: number): Promise<{ codprod: number }> {
    await this.prisma.product_favorites.upsert({
      where: {
        user_id_codprod: { user_id: userId, codprod },
      },
      create: { user_id: userId, codprod },
      update: {},
    });

    return { codprod };
  }

  /**
   * Desmarca. `deleteMany` e não `delete`: desmarcar o que já não está
   * marcado é o mesmo gesto na tela, e não deve virar 404.
   */
  async desmarcar(
    userId: number,
    codprod: number,
  ): Promise<{ codprod: number }> {
    await this.prisma.product_favorites.deleteMany({
      where: { user_id: userId, codprod },
    });

    return { codprod };
  }
}

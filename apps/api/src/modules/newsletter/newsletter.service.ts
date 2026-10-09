import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Mailing da vitrine.
 *
 * Cadastro repetido não é erro: a pessoa esquece que já se inscreveu, e
 * responder "e-mail já cadastrado" só a faz achar que deu errado. O upsert
 * reativa quem tinha se descadastrado e atualiza o nome, e a resposta é a
 * mesma nos dois casos.
 */
@Injectable()
export class NewsletterService {
  constructor(private readonly prisma: PrismaService) {}

  async inscrever(dados: { email: string; nome?: string; origem?: string }) {
    // Minúsculas porque o UNIQUE é sensível a caixa: "Joao@x.com" e
    // "joao@x.com" virariam duas linhas e dois disparos.
    const email = dados.email.trim().toLowerCase();
    const nome = dados.nome?.trim() || null;

    await this.prisma.newsletter.upsert({
      where: { email },
      create: { email, nome, origem: dados.origem?.trim() || 'home' },
      // Reativa quem tinha saído e completa o nome se agora veio.
      update: { descadastrado_em: null, ...(nome ? { nome } : {}) },
    });

    return { inscrito: true };
  }

  async listar(params: { busca?: string; limit?: number }) {
    const busca = params.busca?.trim();

    const linhas = await this.prisma.newsletter.findMany({
      where: busca
        ? {
            OR: [
              { email: { contains: busca, mode: 'insensitive' } },
              { nome: { contains: busca, mode: 'insensitive' } },
            ],
          }
        : undefined,
      orderBy: { created_at: 'desc' },
      take: params.limit ?? 200,
    });

    const total = await this.prisma.newsletter.count();
    const ativos = await this.prisma.newsletter.count({
      where: { descadastrado_em: null },
    });

    return {
      total,
      ativos,
      inscritos: linhas.map((l) => ({
        id: Number(l.id),
        nome: l.nome,
        email: l.email,
        origem: l.origem,
        ativo: l.descadastrado_em === null,
        created_at: l.created_at,
      })),
    };
  }

  /** Marca a saída em vez de apagar — a prova do pedido precisa sobreviver. */
  async descadastrar(email: string) {
    await this.prisma.newsletter.updateMany({
      where: { email: email.trim().toLowerCase() },
      data: { descadastrado_em: new Date() },
    });

    return { descadastrado: true };
  }
}

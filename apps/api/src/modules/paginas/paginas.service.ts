import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import sanitizeHtml from 'sanitize-html';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Endereços que já são de outra tela — da loja ou do painel (o Traefik manda
 * esses prefixos para o admin). Uma página com esse slug nunca apareceria.
 */
const RESERVADOS = new Set([
  'api', 'busca', 'campanhas', 'carrinho', 'financeiro', 'garantia', 'pedidos',
  'produto', 'vendedor', 'entrar', 'sair', 'excluir-dados',
  'login', 'cadastro', 'painel', 'usuarios', 'checkins', 'fichas', 'banners',
  'mailing', 'configuracoes', 'assets', 'exclusao-dados', 'paginas',
]);

/** O que o editor do painel produz; o resto (script, iframe, on*) sai. */
const LIMPEZA: sanitizeHtml.IOptions = {
  allowedTags: [
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br', 'hr', 'blockquote', 'pre',
    'code', 'strong', 'b', 'em', 'i', 'u', 's', 'sub', 'sup', 'mark', 'span',
    'a', 'ul', 'ol', 'li', 'img', 'table', 'colgroup', 'col', 'thead', 'tbody',
    'tr', 'th', 'td',
  ],
  allowedAttributes: {
    a: ['href', 'target', 'rel'],
    img: ['src', 'alt', 'title', 'width', 'height'],
    th: ['colspan', 'rowspan', 'colwidth'],
    td: ['colspan', 'rowspan', 'colwidth'],
    col: ['style'],
    '*': ['style'],
  },
  allowedStyles: {
    '*': {
      'text-align': [/^(left|right|center|justify)$/],
      color: [/^#[0-9a-f]{3,8}$/i, /^rgba?\([\d\s.,%]+\)$/i],
      'background-color': [/^#[0-9a-f]{3,8}$/i, /^rgba?\([\d\s.,%]+\)$/i],
      'font-size': [/^\d{1,3}(px|em|rem|%)$/],
      'font-family': [/^[\w\s,'"-]+$/],
      width: [/^\d{1,4}(px|%)$/],
      'min-width': [/^\d{1,4}px$/],
    },
  },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  allowedSchemesAppliedToAttributes: ['href', 'src'],
  allowProtocolRelative: false,
};

type Linha = {
  id: bigint;
  slug: string;
  titulo: string;
  conteudo: string;
  publicada: boolean;
  no_rodape: boolean;
  ordem: number;
  created_at: Date;
  updated_at: Date;
};

@Injectable()
export class PaginasService {
  constructor(private readonly prisma: PrismaService) {}

  async publica(slug: string) {
    const p = await this.prisma.paginas.findFirst({ where: { slug, publicada: true } });
    if (!p) throw new NotFoundException('Página não encontrada');
    return { slug: p.slug, titulo: p.titulo, conteudo: p.conteudo, updated_at: p.updated_at };
  }

  /** Páginas do rodapé da loja: publicadas e marcadas, na ordem definida. Público. */
  async rodape() {
    const linhas = await this.prisma.paginas.findMany({
      where: { publicada: true, no_rodape: true },
      orderBy: [{ ordem: 'asc' }, { titulo: 'asc' }],
      select: { slug: true, titulo: true },
    });
    return linhas.map((l) => ({ slug: l.slug, titulo: l.titulo }));
  }

  async listar() {
    const linhas = await this.prisma.paginas.findMany({
      orderBy: [{ ordem: 'asc' }, { titulo: 'asc' }],
    });
    return linhas.map(({ conteudo: _c, ...l }) => ({ ...l, id: Number(l.id) }));
  }

  async detalhe(id: number) {
    return this.format(await this.achar(id));
  }

  async criar(dto: {
    slug: string;
    titulo: string;
    conteudo: string;
    publicada?: boolean;
    no_rodape?: boolean;
    ordem?: number;
  }) {
    await this.conferirSlug(dto.slug);
    const p = await this.prisma.paginas.create({
      data: {
        slug: dto.slug,
        titulo: dto.titulo.trim(),
        conteudo: sanitizeHtml(dto.conteudo, LIMPEZA),
        publicada: dto.publicada ?? true,
        no_rodape: dto.no_rodape ?? false,
        ordem: dto.ordem ?? 0,
      },
    });
    return this.format(p);
  }

  async atualizar(
    id: number,
    dto: {
      slug?: string;
      titulo?: string;
      conteudo?: string;
      publicada?: boolean;
      no_rodape?: boolean;
      ordem?: number;
    },
  ) {
    const atual = await this.achar(id);
    if (dto.slug && dto.slug !== atual.slug) await this.conferirSlug(dto.slug);

    const p = await this.prisma.paginas.update({
      where: { id },
      data: {
        ...(dto.slug ? { slug: dto.slug } : {}),
        ...(dto.titulo ? { titulo: dto.titulo.trim() } : {}),
        ...(dto.conteudo !== undefined ? { conteudo: sanitizeHtml(dto.conteudo, LIMPEZA) } : {}),
        ...(dto.publicada !== undefined ? { publicada: dto.publicada } : {}),
        ...(dto.no_rodape !== undefined ? { no_rodape: dto.no_rodape } : {}),
        ...(dto.ordem !== undefined ? { ordem: dto.ordem } : {}),
        updated_at: new Date(),
      },
    });
    return this.format(p);
  }

  async remover(id: number) {
    await this.achar(id);
    await this.prisma.paginas.delete({ where: { id } });
    return { removida: true };
  }

  private async achar(id: number) {
    const p = await this.prisma.paginas.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('Página não encontrada');
    return p;
  }

  private async conferirSlug(slug: string) {
    if (RESERVADOS.has(slug)) {
      throw new BadRequestException({ slug: [`O endereço /${slug} já é usado por outra tela`] });
    }
    if (await this.prisma.paginas.findUnique({ where: { slug } })) {
      throw new BadRequestException({ slug: [`Já existe uma página em /${slug}`] });
    }
  }

  private format(p: Linha) {
    return { ...p, id: Number(p.id) };
  }
}

import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { StorageService } from '../checkin/storage.service';
import { BANNER_SLOTS, BannerSlot, CHAVE_ROTACAO, ROTACAO } from './banner.slots';

/** O que o MinIO aceita como arte de banner. */
const MIMES = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);

const TAMANHO_MAXIMO = 8 * 1024 * 1024;

/**
 * Banners da vitrine.
 *
 * A arte vai para o MinIO e o Postgres guarda só o ponteiro — mesma divisão da
 * foto de check-in e da ficha de visita.
 *
 * Usa o bucket padrão (`MINIO_BUCKET`, hoje `app-b2b`) com prefixo `banners/`,
 * em vez de bucket próprio: no MinIO cada bucket tem service account own, e a
 * credencial desta API só enxerga o `app-b2b`. Bucket novo exigiria policy no
 * console antes, e sem ela o upload responde 500.
 */
@Injectable()
export class BannerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  /** Os espaços que o layout tem, para o painel montar o select. */
  async slots() {
    return {
      slots: BANNER_SLOTS,
      rotacao: { ...ROTACAO, segundos: await this.segundos() },
    };
  }

  /** Valor fora da faixa (mexido direto no banco) vale como o padrão. */
  private async segundos(): Promise<number> {
    const linha = await this.prisma.settings.findUnique({
      where: { chave: CHAVE_ROTACAO },
    });
    const n = Number(linha?.valor);
    return Number.isInteger(n) && n >= ROTACAO.minimo && n <= ROTACAO.maximo
      ? n
      : ROTACAO.padrao;
  }

  async definirRotacao(segundos: number) {
    const valor = String(segundos);
    await this.prisma.settings.upsert({
      where: { chave: CHAVE_ROTACAO },
      create: { chave: CHAVE_ROTACAO, valor },
      update: { valor, updated_at: new Date() },
    });
    return { ...ROTACAO, segundos };
  }

  /**
   * O que a vitrine consome. Só peça ligada e dentro da agenda, na ordem da
   * rotação.
   *
   * A URL aponta para `/banners/:id/imagem` na própria API, que lê o bucket
   * privado pela rede interna.
   */
  async publicos(slot: BannerSlot) {
    const [linhas, segundos] = await Promise.all([
      this.prisma.banners.findMany({
        where: { slot, ...this.noAr() },
        orderBy: [{ ordem: 'asc' }, { id: 'asc' }],
      }),
      this.segundos(),
    ]);

    return { slot, segundos, banners: await this.comUrl(linhas) };
  }

  /**
   * `GET /banners` sem `slot`: o mesmo filtro de `publicos`, em todos os
   * espaços. A rota só pede a API key, então não pode devolver peça desligada
   * nem fora da agenda — a lista completa fica em `/banners/admin`.
   */
  async vitrine() {
    const linhas = await this.prisma.banners.findMany({
      where: this.noAr(),
      orderBy: [{ slot: 'asc' }, { ordem: 'asc' }, { id: 'asc' }],
    });

    return { banners: await this.comUrl(linhas) };
  }

  /** Ligado e dentro da agenda: entrada vencida (ou sem) e saída por vir (ou sem). */
  private noAr() {
    const agora = new Date();
    return {
      ativo: true,
      AND: [
        { OR: [{ inicia_em: null }, { inicia_em: { lte: agora } }] },
        { OR: [{ termina_em: null }, { termina_em: { gt: agora } }] },
      ],
    };
  }

  /** A listagem do painel: mostra também o que está desligado. */
  async listar(slot?: BannerSlot) {
    const linhas = await this.prisma.banners.findMany({
      where: slot ? { slot } : undefined,
      orderBy: [{ slot: 'asc' }, { ordem: 'asc' }, { id: 'asc' }],
    });

    return { banners: await this.comUrl(linhas) };
  }

  async criar(params: {
    slot: BannerSlot;
    titulo?: string;
    link?: string;
    inicia_em?: Date | null;
    termina_em?: Date | null;
    arquivo?: Express.Multer.File;
    arquivoCelular?: Express.Multer.File;
  }) {
    const arquivo = params.arquivo;
    if (!arquivo) throw new BadRequestException('Envie a imagem do banner.');
    const ext = this.conferirArquivo(arquivo);
    const celular = params.arquivoCelular;
    const extCelular = celular ? this.conferirArquivo(celular) : null;
    if (celular && !BANNER_SLOTS.find((s) => s.id === params.slot)?.celular) {
      throw new BadRequestException('Este espaço não usa versão de celular.');
    }
    this.conferirAgenda(params.inicia_em, params.termina_em);

    // Uma peça nova entra no fim da fila do slot, não no meio da rotação.
    const ultimo = await this.prisma.banners.findFirst({
      where: { slot: params.slot },
      orderBy: { ordem: 'desc' },
      select: { ordem: true },
    });

    const uuid = randomUUID();
    const chave = `banners/${params.slot}/${uuid}.${ext}`;
    const chaveCelular = celular
      ? `banners/${params.slot}/${uuid}-celular.${extCelular}`
      : null;

    try {
      await this.storage.enviar(chave, arquivo.buffer, arquivo.mimetype);
      if (celular && chaveCelular) {
        await this.storage.enviar(chaveCelular, celular.buffer, celular.mimetype);
      }
      const criado = await this.prisma.banners.create({
        data: {
          slot: params.slot,
          object_key: chave,
          object_key_celular: chaveCelular,
          mime: arquivo.mimetype,
          bytes: arquivo.size,
          titulo: params.titulo?.trim() || null,
          link: params.link?.trim() || null,
          inicia_em: params.inicia_em ?? null,
          termina_em: params.termina_em ?? null,
          ordem: (ultimo?.ordem ?? -1) + 1,
        },
      });

      return (await this.comUrl([criado]))[0];
    } catch (erro) {
      // Falhou no meio: sem isto o objeto fica órfão no bucket, ocupando espaço
      // sem nenhuma linha que o referencie.
      await this.removerArtes(chave, chaveCelular);
      throw erro;
    }
  }

  async atualizar(
    id: bigint,
    dados: {
      titulo?: string;
      link?: string;
      ordem?: number;
      ativo?: boolean;
      inicia_em?: Date | null;
      termina_em?: Date | null;
    },
  ) {
    const atual = await this.exigir(id);
    this.conferirAgenda(
      dados.inicia_em !== undefined ? dados.inicia_em : atual.inicia_em,
      dados.termina_em !== undefined ? dados.termina_em : atual.termina_em,
    );

    const atualizado = await this.prisma.banners.update({
      where: { id },
      data: {
        ...(dados.titulo !== undefined
          ? { titulo: dados.titulo.trim() || null }
          : {}),
        ...(dados.link !== undefined
          ? { link: dados.link.trim() || null }
          : {}),
        ...(dados.ordem !== undefined ? { ordem: dados.ordem } : {}),
        ...(dados.ativo !== undefined ? { ativo: dados.ativo } : {}),
        ...(dados.inicia_em !== undefined ? { inicia_em: dados.inicia_em } : {}),
        ...(dados.termina_em !== undefined
          ? { termina_em: dados.termina_em }
          : {}),
        updated_at: new Date(),
      },
    });

    return (await this.comUrl([atualizado]))[0];
  }

  /**
   * Reordena um slot inteiro de uma vez.
   *
   * Em lote, e não um PATCH por peça, porque arrastar um card no painel mexe na
   * posição de todos os outros — mandar item a item deixaria a rotação
   * embaralhada no meio do caminho.
   */
  async reordenar(slot: BannerSlot, ids: bigint[]) {
    const doSlot = await this.prisma.banners.findMany({
      where: { slot },
      select: { id: true },
    });

    const conhecidos = new Set(doSlot.map((b) => b.id.toString()));
    const desconhecido = ids.find((id) => !conhecidos.has(id.toString()));
    if (desconhecido !== undefined) {
      throw new BadRequestException(
        `O banner ${desconhecido} não é deste espaço.`,
      );
    }

    await this.prisma.$transaction(
      ids.map((id, i) =>
        this.prisma.banners.update({
          where: { id },
          data: { ordem: i, updated_at: new Date() },
        }),
      ),
    );

    return this.listar(slot);
  }

  async remover(id: bigint) {
    const banner = await this.exigir(id);

    await this.prisma.banners.delete({ where: { id } });
    // O objeto some junto: banner apagado não volta, e arte órfã no bucket
    // ninguém encontra depois para limpar.
    await this.removerArtes(banner.object_key, banner.object_key_celular);

    return { id: Number(id), removido: true };
  }

  private async removerArtes(...chaves: (string | null | undefined)[]) {
    for (const chave of chaves) {
      if (chave) await this.storage.remover(chave).catch(() => undefined);
    }
  }

  /** A arte e o tipo dela, para a rota pública entregar. */
  async lerImagem(
    id: bigint,
    celular = false,
  ): Promise<{ conteudo: NodeJS.ReadableStream; mime: string }> {
    const banner = await this.exigir(id);
    if (celular && banner.object_key_celular) {
      const ext = banner.object_key_celular.split('.').pop();
      return {
        conteudo: await this.storage.ler(banner.object_key_celular),
        mime: [...MIMES].find(([, e]) => e === ext)?.[0] ?? banner.mime,
      };
    }
    return {
      conteudo: await this.storage.ler(banner.object_key),
      mime: banner.mime,
    };
  }

  private async exigir(id: bigint) {
    const banner = await this.prisma.banners.findUnique({ where: { id } });
    if (!banner) throw new NotFoundException('Banner não encontrado');
    return banner;
  }

  private conferirAgenda(inicia?: Date | null, termina?: Date | null) {
    if (inicia && termina && termina <= inicia) {
      throw new BadRequestException(
        'A saída do ar precisa ser depois da entrada.',
      );
    }
  }

  private conferirArquivo(arquivo: Express.Multer.File): string {
    const ext = MIMES.get(arquivo.mimetype);
    if (!ext) {
      throw new BadRequestException('A imagem precisa ser JPEG, PNG ou WebP.');
    }
    if (arquivo.size > TAMANHO_MAXIMO) {
      throw new BadRequestException('A imagem passa de 8 MB.');
    }

    return ext;
  }

  private async comUrl(
    linhas: {
      id: bigint;
      slot: string;
      object_key: string;
      object_key_celular?: string | null;
      mime: string;
      bytes: number;
      titulo: string | null;
      link: string | null;
      ordem: number;
      ativo: boolean;
      inicia_em: Date | null;
      termina_em: Date | null;
      created_at: Date;
    }[],
  ) {
    // Absoluta porque o app usa a URL direto; aponta para a API, que lê o
    // MinIO pela rede interna (ver `lerImagem`).
    const base = (
      process.env.API_PUBLIC_URL?.trim() ||
      'https://api-b2b.socialdistribuidora.com.br/api'
    ).replace(/\/+$/, '');

    return Promise.all(
      linhas.map((b) => ({
        id: Number(b.id),
        slot: b.slot,
        url: `${base}/banners/${b.id}/imagem`,
        url_celular: b.object_key_celular
          ? `${base}/banners/${b.id}/imagem?versao=celular`
          : null,
        mime: b.mime,
        bytes: b.bytes,
        titulo: b.titulo,
        link: b.link,
        ordem: b.ordem,
        ativo: b.ativo,
        inicia_em: b.inicia_em,
        termina_em: b.termina_em,
        created_at: b.created_at,
      })),
    );
  }
}

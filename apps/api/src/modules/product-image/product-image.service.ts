import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import axios from 'axios';
import { Client } from 'minio';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ArmazenamentoConfigService,
  FotosProduto,
} from '../armazenamento/armazenamento-config.service';

/** Uma chave do bucket já interpretada como foto de um produto. */
type Foto = {
  codprod: number;
  indice: number;
  objectKey: string;
  bytes: number | null;
  etag: string | null;
  modificadoEm: Date | null;
};

/**
 * Espelho local das fotos de produto que vivem no bucket S3 da integração de
 * armazenamento (Configurações → Integrações).
 *
 * Por que existe: `AD_IMGPRODUTOS`, no Oracle, é **fila de exportação** e não
 * catálogo — a linha some depois que a imagem sobe. Medido em 24/08/2026: 2
 * linhas na tabela contra 64.740 imagens no bucket. A fonte de verdade é o
 * bucket, que é público para leitura e para listagem.
 *
 * Por que indexar em vez de montar a URL no front: só ~34% dos produtos ativos
 * de revenda têm foto. Montar `{codprod}_1.png` no cliente faria dois terços
 * dos cards renderizarem uma <img> quebrada. E a PDP tem galeria — sem índice
 * não há como saber quantas fotos o produto tem.
 */
@Injectable()
export class ProductImageService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ProductImageService.name);

  /** Produto fora do índice recebe o endereço da foto 1 mesmo assim. */
  private readonly reserva: boolean;
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly armazenamento: ArmazenamentoConfigService,
  ) {
    this.reserva = process.env.PRODUTO_IMG_RESERVA === 'true';
  }

  /** Com PRODUTO_IMG_SYNC_MIN, refaz o índice na partida e a cada N minutos. */
  onModuleInit(): void {
    const minutos = Number(process.env.PRODUTO_IMG_SYNC_MIN);
    if (!(minutos > 0)) return;

    const rodar = () =>
      this.sync().catch((e: Error) =>
        this.logger.warn(`Sync de fotos falhou: ${e.message}`),
      );
    void rodar();
    this.timer = setInterval(() => void rodar(), minutos * 60_000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  private urlReserva(p: FotosProduto, codprod: number): string | null {
    return this.reserva && codprod > 0
      ? this.armazenamento.urlFoto(p, `${p.prefixo}${codprod}_1.png`)
      : null;
  }

  /**
   * Foto de capa de vários produtos de uma vez — a de menor índice.
   *
   * Uma query só para a página inteira: a listagem devolve até 200 produtos e
   * uma consulta por produto seria N+1 contra o Postgres.
   */
  async capas(codprods: number[]): Promise<Map<number, string>> {
    const capas = new Map<number, string>();
    if (!codprods.length) return capas;
    const { produtos } = await this.armazenamento.config();

    const linhas = await this.prisma.product_images.findMany({
      where: { codprod: { in: codprods } },
      select: { codprod: true, indice: true, object_key: true },
      orderBy: [{ codprod: 'asc' }, { indice: 'asc' }],
    });

    for (const l of linhas) {
      // orderBy garante que a primeira vista é a de menor índice.
      if (capas.has(l.codprod)) continue;
      const url = this.armazenamento.urlFoto(produtos, l.object_key);
      if (url) capas.set(l.codprod, url);
    }

    for (const codprod of codprods) {
      const reserva = this.urlReserva(produtos, codprod);
      if (reserva && !capas.has(codprod)) capas.set(codprod, reserva);
    }

    return capas;
  }

  /** Galeria completa de um produto, na ordem do índice. */
  async galeria(codprod: number): Promise<string[]> {
    const { produtos } = await this.armazenamento.config();
    const linhas = await this.prisma.product_images.findMany({
      where: { codprod },
      select: { object_key: true },
      orderBy: { indice: 'asc' },
    });

    const reserva = linhas.length ? null : this.urlReserva(produtos, codprod);
    if (reserva) return [reserva];

    return linhas
      .map((l) => this.armazenamento.urlFoto(produtos, l.object_key))
      .filter((u): u is string => u !== null);
  }

  /**
   * Varre o bucket inteiro e refaz o índice.
   *
   * Chaves fora do padrão `{codprod}_{indice}.png` são ignoradas: 93 das
   * 64.740 fogem dele (`01.png`, `032020-1.png`, `103033__1.png`) e não dá
   * para saber a que produto pertencem.
   */
  async sync(): Promise<{
    objetos: number;
    indexadas: number;
    ignoradas: number;
    produtos: number;
    removidas: number;
  }> {
    // A coluna é TIMESTAMP(0): com milissegundos, o arredondamento para baixo
    // faria a limpeza apagar as linhas recém-gravadas.
    const inicio = new Date();
    inicio.setMilliseconds(0);

    const { fotos, objetos, ignoradas } = await this.listarBucket();

    for (let i = 0; i < fotos.length; i += 500) {
      await this.gravarLote(fotos.slice(i, i + 500), inicio);
    }

    // Quem não foi visto nesta rodada saiu do bucket.
    const { count: removidas } = await this.prisma.product_images.deleteMany({
      where: { sincronizado_em: { lt: inicio } },
    });

    const produtos = new Set(fotos.map((f) => f.codprod)).size;

    this.logger.log(
      `Sync de fotos: ${objetos} objetos, ${fotos.length} indexadas, ` +
        `${ignoradas} ignoradas, ${produtos} produtos, ${removidas} removidas.`,
    );

    return {
      objetos,
      indexadas: fotos.length,
      ignoradas,
      produtos,
      removidas,
    };
  }

  /** Quantas fotos e quantos produtos o índice tem agora. */
  async status() {
    const [fotos, produtos, ultima] = await Promise.all([
      this.prisma.product_images.count(),
      this.prisma.product_images
        .findMany({ distinct: ['codprod'], select: { codprod: true } })
        .then((r) => r.length),
      this.prisma.product_images.findFirst({
        orderBy: { sincronizado_em: 'desc' },
        select: { sincronizado_em: true },
      }),
    ]);

    return {
      fotos,
      produtos,
      sincronizado_em: ultima?.sincronizado_em ?? null,
    };
  }

  /**
   * Lista as fotos do bucket.
   *
   * Com conexão configurada, lista com a chave da integração — serve para
   * bucket privado também. Sem ela, tenta a listagem anônima pelo link
   * público (`PRODUTO_IMG_LIST_URL`), como antes.
   */
  private async listarBucket(): Promise<{
    fotos: Foto[];
    objetos: number;
    ignoradas: number;
  }> {
    const { produtos } = await this.armazenamento.config();
    const cliente = await this.armazenamento.cliente();
    return cliente
      ? this.listarComChave(cliente, produtos)
      : this.listarAnonimo(produtos);
  }

  private async listarComChave(
    cliente: Client,
    p: FotosProduto,
  ): Promise<{ fotos: Foto[]; objetos: number; ignoradas: number }> {
    const fotos: Foto[] = [];
    let objetos = 0;
    let ignoradas = 0;

    const fluxo = cliente.listObjectsV2(p.bucket, p.prefixo, true);
    for await (const item of fluxo as AsyncIterable<{
      name?: string;
      size?: number;
      etag?: string;
      lastModified?: Date;
    }>) {
      if (!item.name) continue;
      objetos++;
      const foto = this.interpretar(p.prefixo, {
        chave: item.name,
        bytes: item.size ?? null,
        etag: item.etag ?? null,
        modificadoEm: item.lastModified ?? null,
      });
      if (foto) fotos.push(foto);
      else ignoradas++;
    }

    return { fotos, objetos, ignoradas };
  }

  /**
   * Percorre o ListObjectsV2 anônimo, página a página.
   *
   * O XML é lido por regex em vez de parser: são quatro campos de um formato
   * fixo do S3, e o projeto não tem dependência de XML.
   */
  private async listarAnonimo(p: FotosProduto): Promise<{
    fotos: Foto[];
    objetos: number;
    ignoradas: number;
  }> {
    const base = (
      process.env.PRODUTO_IMG_LIST_URL?.trim() ||
      process.env.PRODUTO_IMG_BASE_URL?.trim() ||
      ''
    ).replace(/\/+$/, '');
    if (!base) {
      throw new Error(
        'Armazenamento não configurado (Configurações → Integrações).',
      );
    }

    const fotos: Foto[] = [];
    let objetos = 0;
    let ignoradas = 0;
    let token: string | null = null;

    do {
      const params: Record<string, string | number> = {
        'list-type': 2,
        prefix: p.prefixo,
        'max-keys': 1000,
      };
      if (token) params['continuation-token'] = token;

      const resposta = await axios.get<string>(`${base}/${p.bucket}`, {
        params,
        responseType: 'text',
        timeout: 30_000,
      });

      const xml: string = String(resposta.data);

      for (const bloco of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
        objetos++;
        const chave = bloco[1].match(/<Key>([^<]+)<\/Key>/)?.[1];
        const bytes = bloco[1].match(/<Size>(\d+)<\/Size>/)?.[1];
        const etag = bloco[1].match(/<ETag>([^<]+)<\/ETag>/)?.[1];
        const modificado = bloco[1].match(
          /<LastModified>([^<]+)<\/LastModified>/,
        )?.[1];
        const foto = chave
          ? this.interpretar(p.prefixo, {
              chave: this.desescapar(chave),
              bytes: bytes ? Number(bytes) : null,
              etag: etag ? this.desescapar(etag) : null,
              modificadoEm: modificado ? new Date(modificado) : null,
            })
          : null;
        if (foto) fotos.push(foto);
        else ignoradas++;
      }

      const truncado = /<IsTruncated>true<\/IsTruncated>/.test(xml);
      const proximo = xml.match(
        /<NextContinuationToken>([^<]+)<\/NextContinuationToken>/,
      );
      token = truncado && proximo ? this.desescapar(proximo[1]) : null;
    } while (token);

    return { fotos, objetos, ignoradas };
  }

  /** Um objeto do bucket vira Foto, ou null se a chave foge do padrão. */
  private interpretar(
    prefixo: string,
    o: {
      chave: string;
      bytes: number | null;
      etag: string | null;
      modificadoEm: Date | null;
    },
  ): Foto | null {
    if (!o.chave.startsWith(prefixo)) return null;
    const partes = o.chave.slice(prefixo.length).match(/^(\d+)_(\d+)\.png$/i);
    if (!partes) return null;

    const codprod = Number(partes[1]);
    const indice = Number(partes[2]);
    // SMALLINT no Postgres. Índice fora disso seria chave malformada.
    if (!codprod || !indice || indice > 32767) return null;

    return {
      codprod,
      indice,
      objectKey: o.chave,
      bytes: o.bytes,
      // O S3 devolve a ETag entre aspas.
      etag: o.etag ? o.etag.replace(/"/g, '').slice(0, 64) || null : null,
      modificadoEm: o.modificadoEm,
    };
  }

  private desescapar(s: string): string {
    return s
      .replace(/&#34;/g, '"')
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&#39;/g, "'");
  }

  /**
   * Grava um lote com INSERT ... ON CONFLICT.
   *
   * Em lote e não linha a linha porque são ~65 mil chaves: um upsert por foto
   * seria 65 mil idas ao Postgres.
   */
  private async gravarLote(lote: Foto[], carimbo: Date): Promise<void> {
    if (!lote.length) return;

    const valores: unknown[] = [];
    const grupos = lote.map((f, i) => {
      const b = i * 7;
      valores.push(
        f.codprod,
        f.indice,
        f.objectKey,
        f.bytes,
        f.etag,
        f.modificadoEm,
        carimbo,
      );
      return `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7})`;
    });

    await this.prisma.$executeRawUnsafe(
      `insert into product_images
         (codprod, indice, object_key, bytes, etag, modificado_em, sincronizado_em)
       values ${grupos.join(',')}
       on conflict (codprod, indice) do update set
         object_key      = excluded.object_key,
         bytes           = excluded.bytes,
         etag            = excluded.etag,
         modificado_em   = excluded.modificado_em,
         sincronizado_em = excluded.sincronizado_em`,
      ...valores,
    );
  }
}

import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import axios from 'axios';
import { PrismaService } from '../../prisma/prisma.service';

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
 * Espelho local das fotos de produto que vivem no bucket do MinIO.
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

  private readonly base: string;
  /** Endereço usado para listar o bucket; pode ser interno. */
  private readonly baseLista: string;
  /** Produto fora do índice recebe o endereço da foto 1 mesmo assim. */
  private readonly reserva: boolean;
  private timer?: NodeJS.Timeout;
  private readonly bucket: string;
  private readonly prefixo: string;

  constructor(private readonly prisma: PrismaService) {
    this.base = (
      process.env.PRODUTO_IMG_BASE_URL ??
      'https://storage-s3.socialdistribuidora.com.br'
    ).replace(/\/+$/, '');
    this.baseLista = (process.env.PRODUTO_IMG_LIST_URL?.trim() || this.base).replace(
      /\/+$/,
      '',
    );
    this.reserva = process.env.PRODUTO_IMG_RESERVA === 'true';
    this.bucket = process.env.PRODUTO_IMG_BUCKET ?? 'social-distribuidora';
    this.prefixo = process.env.PRODUTO_IMG_PREFIX ?? 'Img_Produtos/';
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

  private urlReserva(codprod: number): string | null {
    return this.reserva && codprod > 0
      ? this.url(`${this.prefixo}${codprod}_1.png`)
      : null;
  }

  /** URL pública de uma chave. O bucket serve leitura anônima. */
  url(objectKey: string): string {
    return `${this.base}/${this.bucket}/${objectKey}`;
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

    const linhas = await this.prisma.product_images.findMany({
      where: { codprod: { in: codprods } },
      select: { codprod: true, indice: true, object_key: true },
      orderBy: [{ codprod: 'asc' }, { indice: 'asc' }],
    });

    for (const l of linhas) {
      // orderBy garante que a primeira vista é a de menor índice.
      if (!capas.has(l.codprod)) capas.set(l.codprod, this.url(l.object_key));
    }

    for (const codprod of codprods) {
      const reserva = this.urlReserva(codprod);
      if (reserva && !capas.has(codprod)) capas.set(codprod, reserva);
    }

    return capas;
  }

  /** Galeria completa de um produto, na ordem do índice. */
  async galeria(codprod: number): Promise<string[]> {
    const linhas = await this.prisma.product_images.findMany({
      where: { codprod },
      select: { object_key: true },
      orderBy: { indice: 'asc' },
    });

    const reserva = linhas.length ? null : this.urlReserva(codprod);
    if (reserva) return [reserva];

    return linhas.map((l) => this.url(l.object_key));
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
   * Percorre o ListObjectsV2 do bucket, página a página.
   *
   * O XML é lido por regex em vez de parser: são quatro campos de um formato
   * fixo do S3, e o projeto não tem dependência de XML.
   */
  private async listarBucket(): Promise<{
    fotos: Foto[];
    objetos: number;
    ignoradas: number;
  }> {
    const fotos: Foto[] = [];
    let objetos = 0;
    let ignoradas = 0;
    let token: string | null = null;

    do {
      const params: Record<string, string | number> = {
        'list-type': 2,
        prefix: this.prefixo,
        'max-keys': 1000,
      };
      if (token) params['continuation-token'] = token;

      const resposta = await axios.get<string>(
        `${this.baseLista}/${this.bucket}`,
        { params, responseType: 'text', timeout: 30_000 },
      );

      const xml: string = String(resposta.data);

      for (const bloco of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
        objetos++;
        const foto = this.interpretar(bloco[1]);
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

  /** Um bloco <Contents> vira Foto, ou null se a chave foge do padrão. */
  private interpretar(bloco: string): Foto | null {
    const chave = bloco.match(/<Key>([^<]+)<\/Key>/)?.[1];
    if (!chave) return null;

    const nome = this.desescapar(chave).slice(this.prefixo.length);
    const partes = nome.match(/^(\d+)_(\d+)\.png$/i);
    if (!partes) return null;

    const codprod = Number(partes[1]);
    const indice = Number(partes[2]);
    // SMALLINT no Postgres. Índice fora disso seria chave malformada.
    if (!codprod || !indice || indice > 32767) return null;

    const bytes = bloco.match(/<Size>(\d+)<\/Size>/)?.[1];
    const etag = bloco.match(/<ETag>([^<]+)<\/ETag>/)?.[1];
    const modificado = bloco.match(
      /<LastModified>([^<]+)<\/LastModified>/,
    )?.[1];

    return {
      codprod,
      indice,
      objectKey: this.desescapar(chave),
      bytes: bytes ? Number(bytes) : null,
      // O S3 devolve a ETag entre aspas, escapadas como &#34; no XML.
      etag: etag ? this.desescapar(etag).replace(/"/g, '').slice(0, 64) : null,
      modificadoEm: modificado ? new Date(modificado) : null,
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

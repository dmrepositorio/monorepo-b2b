import {
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  Optional,
} from '@nestjs/common';
import { Client } from 'minio';

/**
 * Bucket e credencial que este StorageService usa. O que não for informado cai
 * nos `MINIO_*` padrão.
 *
 * É por módulo: o módulo que quer bucket próprio declara o token junto do
 * StorageService, e a instância dele nasce apontada para lá. Serve para não
 * jogar tudo num bucket só — foto de check-in é prova de visita e foto de
 * cadastro é material comercial, com retenção e acesso diferentes.
 *
 * A credencial vem junto do bucket porque no MinIO cada bucket tem a sua: a
 * service account de um não enxerga o outro. Bucket sem a credencial dele
 * autentica e leva "Access Denied" no primeiro upload.
 */
export const STORAGE_OPTIONS = 'STORAGE_OPTIONS';

export type StorageOptions = {
  bucket?: string;
  accessKey?: string;
  secretKey?: string;
};

/**
 * MinIO — guarda a foto da fachada do check-in.
 *
 * Configurado pelo `.env` (MINIO_*). Sem `MINIO_ENDPOINT` o serviço fica
 * desligado e qualquer upload falha na cara do vendedor, em vez de aceitar a
 * visita sem a prova: foto é obrigatória, e "não configurado" não pode virar
 * "passou sem foto".
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly client: Client | null;
  private readonly bucket: string;

  /** O bucket só é conferido uma vez por processo. */
  private bucketPronto: Promise<void> | null = null;

  constructor(@Optional() @Inject(STORAGE_OPTIONS) options?: StorageOptions) {
    const endPoint = process.env.MINIO_ENDPOINT?.trim();
    this.bucket =
      options?.bucket?.trim() ||
      process.env.MINIO_BUCKET?.trim() ||
      'checkin-fachada';

    if (!endPoint) {
      this.logger.warn(
        'MINIO_ENDPOINT não configurado — a foto do check-in não vai subir.',
      );
      this.client = null;
      return;
    }

    this.client = new Client({
      endPoint,
      port: Number(process.env.MINIO_PORT ?? 9000),
      useSSL: process.env.MINIO_USE_SSL === 'true',
      accessKey: options?.accessKey?.trim() || process.env.MINIO_ACCESS_KEY || '',
      secretKey: options?.secretKey?.trim() || process.env.MINIO_SECRET_KEY || '',
    });
  }

  get configurado() {
    return this.client !== null;
  }

  async enviar(chave: string, corpo: Buffer, mime: string): Promise<string> {
    const client = this.exigirCliente();
    await this.garantirBucket();

    await client.putObject(this.bucket, chave, corpo, corpo.length, {
      'Content-Type': mime,
    });

    return chave;
  }

  /**
   * URL para ver a foto.
   *
   * Com `MINIO_PUBLIC_URL` preenchido, monta o link direto — serve quando o
   * bucket é público. Sem ele, assina uma URL temporária, que é o modo certo
   * com bucket privado.
   */
  async url(chave: string, segundos = 3600): Promise<string> {
    const base = process.env.MINIO_PUBLIC_URL?.trim();

    if (base) {
      return `${base.replace(/\/+$/, '')}/${this.bucket}/${chave}`;
    }

    return this.exigirCliente().presignedGetObject(
      this.bucket,
      chave,
      segundos,
    );
  }

  /** O conteúdo do objeto, lido pela rede interna — sem passar por URL pública. */
  async ler(chave: string): Promise<NodeJS.ReadableStream> {
    return this.exigirCliente().getObject(this.bucket, chave);
  }

  async remover(chave: string) {
    await this.exigirCliente().removeObject(this.bucket, chave);
  }

  private exigirCliente(): Client {
    if (!this.client) {
      throw new InternalServerErrorException(
        'Armazenamento de fotos não configurado (MINIO_* no .env).',
      );
    }

    return this.client;
  }

  private garantirBucket() {
    this.bucketPronto ??= (async () => {
      const client = this.exigirCliente();

      if (!(await client.bucketExists(this.bucket))) {
        await client.makeBucket(this.bucket);
        this.logger.log(`Bucket ${this.bucket} criado.`);
      }
    })().catch((erro) => {
      // Não deixa a promessa falha grudada: a próxima tentativa refaz.
      this.bucketPronto = null;
      throw erro;
    });

    return this.bucketPronto;
  }
}

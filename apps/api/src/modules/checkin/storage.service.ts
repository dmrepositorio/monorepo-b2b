import {
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  Optional,
} from '@nestjs/common';
import { Client } from 'minio';
import {
  ArmazenamentoConfigService,
  Credenciais,
} from '../armazenamento/armazenamento-config.service';

/**
 * Bucket e credencial que este StorageService usa. O endereço do S3 é sempre o
 * da integração de armazenamento; o que não for informado aqui cai no
 * `MINIO_BUCKET` e na chave da integração.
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
 * Armazenamento S3 — foto da fachada do check-in, banners, cadastro de visita.
 *
 * A conexão vem da integração de armazenamento (painel → Configurações →
 * Integrações; sem ela, `MINIO_*` do `.env`). Cada instância só escolhe o
 * bucket e, se quiser, uma credencial própria. Sem conexão, qualquer upload
 * falha na cara do vendedor em vez de aceitar a visita sem a prova: foto é
 * obrigatória, e "não configurado" não pode virar "passou sem foto".
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly bucket: string;
  private readonly credenciais: Credenciais;

  /** O bucket é conferido uma vez por cliente (muda se a conexão mudar). */
  private bucketPronto = new WeakMap<Client, Promise<void>>();

  constructor(
    private readonly armazenamento: ArmazenamentoConfigService,
    @Optional() @Inject(STORAGE_OPTIONS) options?: StorageOptions,
  ) {
    this.bucket =
      options?.bucket?.trim() ||
      process.env.MINIO_BUCKET?.trim() ||
      'checkin-fachada';
    this.credenciais = {
      accessKey: options?.accessKey,
      secretKey: options?.secretKey,
    };
  }

  async enviar(chave: string, corpo: Buffer, mime: string): Promise<string> {
    const client = await this.exigirCliente();
    await this.garantirBucket(client);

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

    return (await this.exigirCliente()).presignedGetObject(
      this.bucket,
      chave,
      segundos,
    );
  }

  /** O conteúdo do objeto, lido pela rede interna — sem passar por URL pública. */
  async ler(chave: string): Promise<NodeJS.ReadableStream> {
    return (await this.exigirCliente()).getObject(this.bucket, chave);
  }

  async remover(chave: string) {
    await (await this.exigirCliente()).removeObject(this.bucket, chave);
  }

  private async exigirCliente(): Promise<Client> {
    const client = await this.armazenamento.cliente(this.credenciais);
    if (!client) {
      this.logger.warn('Armazenamento não configurado — a foto não vai subir.');
      throw new InternalServerErrorException(
        'Armazenamento de arquivos não configurado (Configurações → Integrações).',
      );
    }

    return client;
  }

  private garantirBucket(client: Client) {
    let pronto = this.bucketPronto.get(client);
    if (!pronto) {
      pronto = (async () => {
        if (!(await client.bucketExists(this.bucket))) {
          await client.makeBucket(this.bucket);
          this.logger.log(`Bucket ${this.bucket} criado.`);
        }
      })().catch((erro) => {
        // Não deixa a promessa falha grudada: a próxima tentativa refaz.
        this.bucketPronto.delete(client);
        throw erro;
      });
      this.bucketPronto.set(client, pronto);
    }
    return pronto;
  }
}

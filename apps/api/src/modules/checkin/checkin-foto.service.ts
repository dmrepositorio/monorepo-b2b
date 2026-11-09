import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import * as exifr from 'exifr';
import { PrismaService } from '../../prisma/prisma.service';
import { StorageService } from './storage.service';

/** Brasília (-03:00), sem horário de verão desde 2019. */
const FUSO_PADRAO_MINUTOS = -180;

/** O que a foto revelou depois de aberta. */
export type FotoAnalisada = {
  buffer: Buffer;
  mime: string;
  bytes: number;
  sha256: string;
  capturadoEm: Date | null;
  atrasoSegundos: number | null;
  cameraMarca: string | null;
  cameraModelo: string | null;
  exifLatitude: number | null;
  exifLongitude: number | null;
  exif: Record<string, unknown> | null;
};

/**
 * Foto da fachada, a prova de que o vendedor esteve na porta do cliente.
 *
 * A regra é "bate na hora, proibido galeria". O app só abre a câmera — mas o
 * app roda no aparelho do vendedor, e o que vem de lá é palavra dele. O que
 * dá para conferir aqui, do lado de cá:
 *
 *   • o EXIF diz quando a câmera bateu a foto. Muito antes de agora = veio da
 *     galeria;
 *   • o SHA-256 pega a mesma foto reaproveitada em outra visita;
 *   • o GPS gravado dentro da foto, quando existe, é uma segunda testemunha
 *     independente do GPS que o app mandou.
 *
 * Nenhum desses é infalível sozinho — aparelho com câmera falsa existe. Por
 * isso tudo fica guardado, inclusive o EXIF cru: o que não bloqueia hoje serve
 * para o gestor olhar depois.
 */
@Injectable()
export class CheckinFotoService {
  private readonly logger = new Logger(CheckinFotoService.name);

  /** Câmera -> upload leva segundos. 10 min é folga larga para rede ruim. */
  private readonly ATRASO_MAXIMO_SEGUNDOS = 600;
  private readonly TAMANHO_MAXIMO_BYTES = 12 * 1024 * 1024;
  private readonly MIMES = ['image/jpeg', 'image/jpg', 'image/png'];

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  /**
   * Confere a foto antes de qualquer coisa entrar no ERP. Recusa aqui não
   * gera check-in — é o que faz "sem foto não registra" valer.
   */
  async analisar(foto?: Express.Multer.File): Promise<FotoAnalisada> {
    if (!foto?.buffer?.length) {
      throw new BadRequestException(
        'Tire a foto da fachada do cliente para registrar a visita.',
      );
    }

    if (!this.MIMES.includes(foto.mimetype)) {
      throw new BadRequestException(
        `Formato de imagem não aceito (${foto.mimetype}).`,
      );
    }

    if (foto.size > this.TAMANHO_MAXIMO_BYTES) {
      throw new BadRequestException('A foto passou de 12 MB.');
    }

    const sha256 = createHash('sha256').update(foto.buffer).digest('hex');

    const repetida = await this.prisma.checkin_foto.findFirst({
      where: { sha256 },
      select: { codchk: true, codparc: true },
    });

    if (repetida) {
      throw new BadRequestException(
        'Esta foto já foi usada em outra visita. Tire uma foto nova da ' +
          'fachada.',
      );
    }

    const exif = await this.lerExif(foto.buffer);
    const capturadoEm = this.horaDaCamera(
      exif?.DateTimeOriginal ?? exif?.CreateDate,
      exif?.OffsetTimeOriginal ?? exif?.OffsetTime,
    );

    const atrasoSegundos =
      capturadoEm === null
        ? null
        : Math.round((Date.now() - capturadoEm.getTime()) / 1000);

    // Foto velha = foto de galeria. Só bloqueia quando a câmera gravou o
    // horário; sem EXIF não dá para acusar, e sobra o relógio do servidor.
    if (atrasoSegundos !== null && atrasoSegundos > this.ATRASO_MAXIMO_SEGUNDOS) {
      throw new BadRequestException(
        `Esta foto foi tirada ${this.formatar(atrasoSegundos)} atrás. ` +
          'A foto da fachada tem que ser batida na hora da visita.',
      );
    }

    return {
      buffer: foto.buffer,
      mime: foto.mimetype,
      bytes: foto.size,
      sha256,
      capturadoEm,
      atrasoSegundos,
      cameraMarca: this.texto(exif?.Make),
      cameraModelo: this.texto(exif?.Model),
      exifLatitude: this.numero(exif?.latitude),
      exifLongitude: this.numero(exif?.longitude),
      exif,
    };
  }

  /**
   * Sobe para o MinIO. Roda **antes** de gravar o check-in no ERP: se o
   * armazenamento estiver fora, a visita não é registrada — em vez de sobrar
   * um check-in sem a prova.
   */
  async enviar(codparc: number, analise: FotoAnalisada): Promise<string> {
    const extensao = analise.mime.includes('png') ? 'png' : 'jpg';
    const mes = new Date().toISOString().slice(0, 7);
    const chave = `${codparc}/${mes}/${randomUUID()}.${extensao}`;

    await this.storage.enviar(chave, analise.buffer, analise.mime);

    return chave;
  }

  async gravar(
    codchk: number,
    codparc: number,
    codvend: number,
    objectKey: string,
    analise: FotoAnalisada,
    gps: { latitude: number; longitude: number },
  ) {
    await this.prisma.checkin_foto.create({
      data: {
        codchk,
        codparc,
        codvend,
        object_key: objectKey,
        mime: analise.mime,
        bytes: analise.bytes,
        sha256: analise.sha256,
        capturado_em: analise.capturadoEm,
        atraso_segundos: analise.atrasoSegundos,
        camera_marca: analise.cameraMarca,
        camera_modelo: analise.cameraModelo,
        gps_latitude: gps.latitude,
        gps_longitude: gps.longitude,
        exif_latitude: analise.exifLatitude,
        exif_longitude: analise.exifLongitude,
        exif: this.paraJson(analise.exif),
      },
    });
  }

  /** Desfaz o upload quando o check-in não chegou a ser gravado. */
  async descartar(chave: string) {
    await this.storage.remover(chave).catch((erro) => {
      this.logger.warn(`Não deu para apagar ${chave}: ${erro?.message}`);
    });
  }

  /** Fotos de um vendedor, já com link para ver. */
  async doVendedor(codvend: number, limit = 50) {
    const fotos = await this.prisma.checkin_foto.findMany({
      where: { codvend },
      orderBy: { recebido_em: 'desc' },
      take: limit,
    });

    return Promise.all(
      fotos.map(async (f) => ({
        codchk: f.codchk,
        codparc: f.codparc,
        url: await this.storage.url(f.object_key),
        capturado_em: f.capturado_em,
        recebido_em: f.recebido_em,
        atraso_segundos: f.atraso_segundos,
        camera: [f.camera_marca, f.camera_modelo].filter(Boolean).join(' '),
        gps: { latitude: f.gps_latitude, longitude: f.gps_longitude },
        gps_da_foto:
          f.exif_latitude === null
            ? null
            : { latitude: f.exif_latitude, longitude: f.exif_longitude },
      })),
    );
  }

  private async lerExif(buffer: Buffer) {
    try {
      const bruto = (await exifr.parse(buffer, true)) as
        | Record<string, unknown>
        | undefined;

      return bruto ?? null;
    } catch (erro: any) {
      // Sem EXIF não é motivo para recusar: aparelho que não grava existe.
      this.logger.warn(`EXIF ilegível: ${erro?.message}`);
      return null;
    }
  }

  /**
   * O EXIF cru traz Date e, em alguns aparelhos, a miniatura em binário. O
   * primeiro o Postgres aceita como texto; o segundo inflaria a linha à toa.
   */
  private paraJson(exif: Record<string, unknown> | null) {
    if (!exif) return undefined;

    const limpo: Record<string, unknown> = {};

    for (const [chave, valor] of Object.entries(exif)) {
      if (valor === null || valor === undefined) continue;
      if (Buffer.isBuffer(valor) || ArrayBuffer.isView(valor)) continue;

      limpo[chave] = valor instanceof Date ? valor.toISOString() : valor;
    }

    return limpo as Prisma.InputJsonValue;
  }

  private data(valor: unknown): Date | null {
    if (!valor) return null;

    const data = valor instanceof Date ? valor : new Date(String(valor));
    return Number.isNaN(data.getTime()) ? null : data;
  }

  /**
   * O EXIF grava a hora do relógio do celular, sem fuso. O exifr monta o Date
   * no fuso do servidor (UTC no container), e a foto de agora em Goiânia
   * chegava "3 h atrás". Os campos locais do Date são a hora da parede; o fuso
   * vem do OffsetTime quando o aparelho grava, senão o de Brasília.
   */
  private horaDaCamera(valor: unknown, offset: unknown): Date | null {
    const parede = this.data(valor);
    if (!parede) return null;

    const m = /^([+-])(\d{2}):?(\d{2})$/.exec(String(offset ?? '').trim());
    const minutos = m
      ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]))
      : FUSO_PADRAO_MINUTOS;

    const comoUtc = Date.UTC(
      parede.getFullYear(),
      parede.getMonth(),
      parede.getDate(),
      parede.getHours(),
      parede.getMinutes(),
      parede.getSeconds(),
    );

    return new Date(comoUtc - minutos * 60_000);
  }

  private texto(valor: unknown): string | null {
    const limpo = valor === null || valor === undefined ? '' : String(valor).trim();
    return limpo ? limpo.slice(0, 80) : null;
  }

  private numero(valor: unknown): number | null {
    if (valor === null || valor === undefined) return null;

    const n = Number(valor);
    return Number.isFinite(n) && n !== 0 ? n : null;
  }

  private formatar(segundos: number) {
    if (segundos < 3600) return `${Math.round(segundos / 60)} min`;
    if (segundos < 86400) return `${Math.round(segundos / 3600)} h`;

    const dias = Math.round(segundos / 86400);
    return `${dias} ${dias === 1 ? 'dia' : 'dias'}`;
  }
}

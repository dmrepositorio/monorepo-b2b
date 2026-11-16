import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { StorageService } from '../checkin/storage.service';
import {
  chaveUsoGoogleGeocoding,
  cotaGoogleGeocoding,
} from '../../common/utils/google-geocoding.util';
import { SettingsService } from '../settings/settings.service';
import { SankhyaRepository } from '../sankhya/sankhya.repository';
import { onlyDigits } from '../../common/utils/documento.util';
import { ListAdminCheckinsDto, ListAdminFichasDto } from './dto/admin.dto';

/**
 * As fotos do painel vêm de dois buckets diferentes: check-in num, cadastro de
 * visita no outro, cada um com a sua credencial. Por isso dois StorageService.
 */
export const STORAGE_CHECKIN = 'STORAGE_CHECKIN_ADMIN';
export const STORAGE_FICHA = 'STORAGE_FICHA_ADMIN';

/** Mesmo raio que o CheckinService usa para decidir se a visita vale. */
const RAIO_METROS = 200;

@Injectable()
export class AdminPanelService {
  private readonly logger = new Logger(AdminPanelService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sankhya: SankhyaRepository,
    @Inject(STORAGE_CHECKIN) private readonly storageCheckin: StorageService,
    @Inject(STORAGE_FICHA) private readonly storageFicha: StorageService,
    private readonly settings: SettingsService,
  ) {}

  /**
   * Check-ins de todos os vendedores, cada um com a foto da fachada.
   *
   * O registro do check-in mora no ERP e a foto no Postgres + MinIO; a junção
   * é pelo CODCHK, aqui. Uma consulta só busca as fotos de todos os check-ins
   * da página, senão seriam N idas ao banco para montar uma tela.
   */
  async checkins(filtro: ListAdminCheckinsDto) {
    const registros = await this.sankhya.findCheckinsAdmin({
      codvend: filtro.codvend,
      de: filtro.de,
      ate: filtro.ate,
      limit: filtro.limit,
    });

    if (!registros.length) return [];

    const fotos = await this.prisma.checkin_foto.findMany({
      where: { codchk: { in: registros.map((c) => Number(c.codchk)) } },
    });

    const porCodchk = new Map(fotos.map((f) => [f.codchk, f]));

    return Promise.all(
      registros.map(async (c) => {
        const foto = porCodchk.get(Number(c.codchk));
        const distancia = c.distancia === null ? null : Number(c.distancia);
        const metros = distancia === null ? null : Math.round(distancia * 1000);

        return {
          codchk: Number(c.codchk),
          registrado_em: this.paraIso(c.dhchk),
          vendedor: { codvend: Number(c.codvend), nome: c.nomevend ?? null },
          cliente: { codparc: Number(c.codparc), nome: c.nomeparc ?? null },
          distancia_metros: metros,
          validado: !c.justif && metros !== null && metros <= RAIO_METROS,
          justificativa: c.justif,
          gps: { latitude: c.numlat, longitude: c.numlong },
          foto: foto
            ? {
                url: await this.urlDaLista(foto.object_key),
                capturado_em: foto.capturado_em?.toISOString() ?? null,
                recebido_em: foto.recebido_em.toISOString(),
                atraso_segundos: foto.atraso_segundos,
                camera: [foto.camera_marca, foto.camera_modelo]
                  .filter(Boolean)
                  .join(' '),
                // O GPS de dentro da foto é testemunha independente do GPS que
                // o app mandou: divergência entre os dois é o que o gestor olha.
                gps_da_foto:
                  foto.exif_latitude === null
                    ? null
                    : {
                        latitude: foto.exif_latitude,
                        longitude: foto.exif_longitude,
                      },
                sha256: foto.sha256,
              }
            : null,
        };
      }),
    );
  }

  /**
   * Link da foto para a lista. Assinar o link consulta o MinIO
   * (GetBucketLocation); se isso falhar, a visita aparece sem o link em vez
   * de derrubar a lista inteira. O painel nem usa o link: busca a foto por
   * `/admin/checkins/:codchk/foto`.
   */
  private async urlDaLista(chave: string): Promise<string | null> {
    try {
      return await this.storageCheckin.url(chave);
    } catch (erro) {
      this.logger.warn(`Sem link da foto ${chave}: ${(erro as Error).message}`);
      return null;
    }
  }

  /**
   * O arquivo da foto, lido pela rede interna do MinIO. O painel não depende
   * de URL pública nem de URL assinada com o host interno, que o navegador
   * não alcança.
   */
  async fotoCheckin(codchk: number) {
    const foto = await this.prisma.checkin_foto.findFirst({ where: { codchk } });
    if (!foto) throw new NotFoundException('Check-in sem foto registrada');

    return {
      mime: foto.mime || 'image/jpeg',
      conteudo: await this.storageCheckin.ler(foto.object_key),
    };
  }

  /** Um check-in com tudo que dá para conferir, inclusive o EXIF cru. */
  async checkin(codchk: number) {
    const foto = await this.prisma.checkin_foto.findFirst({ where: { codchk } });

    if (!foto) {
      throw new NotFoundException('Check-in sem foto registrada ou inexistente');
    }

    return {
      codchk,
      vendedor: { codvend: foto.codvend },
      cliente: { codparc: foto.codparc },
      foto: {
        url: await this.storageCheckin.url(foto.object_key),
        mime: foto.mime,
        bytes: foto.bytes,
        sha256: foto.sha256,
        capturado_em: foto.capturado_em?.toISOString() ?? null,
        recebido_em: foto.recebido_em.toISOString(),
        atraso_segundos: foto.atraso_segundos,
        camera: [foto.camera_marca, foto.camera_modelo].filter(Boolean).join(' '),
        gps_do_app: {
          latitude: foto.gps_latitude,
          longitude: foto.gps_longitude,
        },
        gps_da_foto:
          foto.exif_latitude === null
            ? null
            : { latitude: foto.exif_latitude, longitude: foto.exif_longitude },
        exif: foto.exif,
      },
    };
  }

  /**
   * Uso da cota grátis do Google Geocoding no mês. O painel avisa a partir de
   * 80%; passar de 100% não trava nada, só começa a cobrar.
   */
  async usoGeocoding() {
    const chave = chaveUsoGoogleGeocoding();
    const linha = await this.prisma.settings.findUnique({ where: { chave } });
    const usadas = Number(linha?.valor ?? 0) || 0;
    const cota = cotaGoogleGeocoding();

    return {
      configurado: Boolean((await this.settings.chaveGoogleGeocoding()).chave),
      mes: chave.replace('geocoding_google_uso_', ''),
      usadas,
      cota,
      percentual: Math.round((usadas / cota) * 1000) / 10,
    };
  }

  /** As fichas de visita de todos os vendedores, com as fotos. */
  async fichas(filtro: ListAdminFichasDto) {
    const cnpj = filtro.cnpj ? onlyDigits(filtro.cnpj) : undefined;

    const registros = await this.prisma.visit_registrations.findMany({
      where: {
        ...(filtro.seller_code ? { seller_code: filtro.seller_code } : {}),
        ...(cnpj ? { cnpj: { startsWith: cnpj } } : {}),
        ...(filtro.de || filtro.ate
          ? {
              created_at: {
                ...(filtro.de ? { gte: new Date(`${filtro.de}T00:00:00`) } : {}),
                ...(filtro.ate ? { lt: this.diaSeguinte(filtro.ate) } : {}),
              },
            }
          : {}),
      },
      orderBy: { created_at: 'desc' },
      take: filtro.limit ?? 100,
      include: { fotos: true },
    });

    return Promise.all(registros.map((r) => this.formatarFicha(r)));
  }

  async ficha(id: number) {
    const registro = await this.prisma.visit_registrations.findUnique({
      where: { id },
      include: { fotos: true },
    });

    if (!registro) throw new NotFoundException('Ficha não encontrada');

    return this.formatarFicha(registro);
  }

  private async formatarFicha(r: {
    id: bigint;
    seller_code: number;
    seller_name: string;
    codigo_cliente: string;
    regiao: string;
    cidade: string;
    cnpj: string;
    telefone_fixo: string;
    celular: string;
    email: string;
    responsavel_financeiro: string;
    tipo_cadastro: string;
    contrato_social: boolean;
    observacoes: string;
    created_at: Date;
    fotos: { id: bigint; object_key: string; mime: string; bytes: number }[];
  }) {
    return {
      id: Number(r.id),
      vendedor: { codvend: r.seller_code, nome: r.seller_name },
      codigo_cliente: r.codigo_cliente,
      regiao: r.regiao,
      cidade: r.cidade,
      cnpj: r.cnpj,
      telefone_fixo: r.telefone_fixo,
      celular: r.celular,
      email: r.email,
      responsavel_financeiro: r.responsavel_financeiro,
      tipo_cadastro: r.tipo_cadastro,
      contrato_social: r.contrato_social,
      observacoes: r.observacoes,
      created_at: r.created_at.toISOString(),
      fotos: await Promise.all(
        r.fotos.map(async (f) => ({
          id: Number(f.id),
          url: await this.storageFicha.url(f.object_key),
          mime: f.mime,
          bytes: f.bytes,
        })),
      ),
    };
  }

  /**
   * O `ate` é inclusive: o filtro vira "< dia seguinte".
   *
   * Comparar com o próprio dia às 00:00 jogaria fora tudo que foi cadastrado
   * na data escolhida — e "de 01/07 até 31/07" tem que trazer o dia 31.
   */
  private diaSeguinte(data: string): Date {
    const d = new Date(`${data}T00:00:00`);
    d.setDate(d.getDate() + 1);
    return d;
  }

  /** O gateway devolve `ddMMyyyy HH:mm:ss`, que nenhum parser entende. */
  private paraIso(bruto: string | null): string | null {
    if (!bruto) return null;

    const m = /^(\d{2})(\d{2})(\d{4})[ T]?(\d{2}:\d{2}:\d{2})?/.exec(bruto.trim());

    if (!m) return bruto;

    const [, dia, mes, ano, hora] = m;
    return `${ano}-${mes}-${dia}T${hora ?? '00:00:00'}`;
  }
}

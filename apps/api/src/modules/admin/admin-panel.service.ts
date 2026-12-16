import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { CheckinStore } from '../checkin/checkin.store';
import type { Prisma } from '@prisma/client';
import ExcelJS from 'exceljs';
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
    private readonly checkinStore: CheckinStore,
  ) {}

  /**
   * Check-ins de todos os vendedores, cada um com a foto da fachada,
   * paginados (padrão 50 por página) e com busca por cliente e vendedor.
   *
   * O registro do check-in mora na tabela `checkins` e a foto em `checkin_foto`
   * + armazenamento; a junção é pelo CODCHK, aqui. Uma consulta só busca as fotos de todos os check-ins
   * da página, senão seriam N idas ao banco para montar uma tela.
   */
  async checkins(filtro: ListAdminCheckinsDto) {
    const limit = Math.min(Math.max(filtro.limit ?? 50, 1), 1000);
    const page = Math.max(filtro.page ?? 1, 1);

    const { items: registros, total } = await this.checkinStore.pagina({
      codvend: filtro.codvend,
      de: filtro.de,
      ate: filtro.ate,
      cliente: filtro.cliente,
      vendedor: filtro.vendedor,
      page,
      limit,
    });

    const total_pages = Math.max(1, Math.ceil(total / limit));

    if (!registros.length) {
      return { items: [], total, page, limit, total_pages };
    }

    const fotos = await this.prisma.checkin_foto.findMany({
      where: { codchk: { in: registros.map((c) => Number(c.codchk)) } },
    });

    const porCodchk = new Map(fotos.map((f) => [f.codchk, f]));

    const items = await Promise.all(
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

    return { items, total, page, limit, total_pages };
  }

  /**
   * Planilha Excel (.xlsx) com todos os check-ins e seus dados completos
   * (ERP + metadados da foto no Postgres), sem corte de paginação.
   */
  async exportarCheckinsExcel(filtro: {
    codvend?: number;
    de?: string;
    ate?: string;
    cliente?: string;
    vendedor?: string;
  }): Promise<{ buffer: Buffer; nome: string }> {
    const registros = await this.checkinStore.todos(filtro);

    registros.sort((a, b) => {
      const isoA = this.paraIso(a.dhchk) ?? '';
      const isoB = this.paraIso(b.dhchk) ?? '';
      return isoB.localeCompare(isoA) || Number(b.codchk) - Number(a.codchk);
    });

    const porCodchk = await this.buscarFotosPorCodchk(
      registros.map((c) => Number(c.codchk)),
    );

    const livro = new ExcelJS.Workbook();
    livro.creator = 'Social Distribuidora';
    livro.created = new Date();

    const aba = livro.addWorksheet('Check-ins');
    aba.columns = [
      { header: 'Código', key: 'codchk', width: 12 },
      { header: 'Data/Hora', key: 'registrado_em', width: 20, style: { numFmt: 'dd/mm/yyyy hh:mm:ss' } },
      { header: 'Cód. Vendedor', key: 'codvend', width: 15 },
      { header: 'Vendedor', key: 'vendedor', width: 28 },
      { header: 'Cód. Cliente', key: 'codparc', width: 14 },
      { header: 'Cliente', key: 'cliente', width: 38 },
      { header: 'Distância (m)', key: 'distancia_metros', width: 15, style: { numFmt: '#,##0' } },
      { header: 'Validado', key: 'validado', width: 11 },
      { header: 'Justificativa', key: 'justificativa', width: 45 },
      { header: 'Latitude (check-in)', key: 'latitude', width: 19 },
      { header: 'Longitude (check-in)', key: 'longitude', width: 20 },
      { header: 'Latitude (cliente)', key: 'latitude_cliente', width: 18 },
      { header: 'Longitude (cliente)', key: 'longitude_cliente', width: 19 },
      { header: 'Local no mapa', key: 'mapa', width: 42 },
      { header: 'Possui foto', key: 'possui_foto', width: 12 },
      { header: 'Foto capturada em', key: 'foto_capturada_em', width: 20, style: { numFmt: 'dd/mm/yyyy hh:mm:ss' } },
      { header: 'Foto recebida em', key: 'foto_recebida_em', width: 20, style: { numFmt: 'dd/mm/yyyy hh:mm:ss' } },
      { header: 'Atraso foto (s)', key: 'foto_atraso_s', width: 16, style: { numFmt: '#,##0' } },
      { header: 'Câmera', key: 'camera', width: 26 },
      { header: 'Latitude foto (EXIF)', key: 'exif_latitude', width: 20 },
      { header: 'Longitude foto (EXIF)', key: 'exif_longitude', width: 21 },
      { header: 'SHA-256 foto', key: 'sha256', width: 66 },
    ];

    const cabecalho = aba.getRow(1);
    cabecalho.height = 24;
    cabecalho.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cabecalho.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF111827' },
    };
    cabecalho.alignment = { vertical: 'middle' };

    aba.views = [{ state: 'frozen', ySplit: 1 }];
    aba.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: aba.columns.length },
    };

    for (const c of registros) {
      const codchk = Number(c.codchk);
      const foto = porCodchk.get(codchk);
      const distancia = c.distancia === null ? null : Number(c.distancia);
      const metros = distancia === null ? null : Math.round(distancia * 1000);
      const validado = !c.justif && metros !== null && metros <= RAIO_METROS;
      const lat = this.coordenada(c.numlat);
      const lng = this.coordenada(c.numlong);
      const latCliente = this.coordenada(c.numlatparc);
      const lngCliente = this.coordenada(c.numlongparc);
      const mapaUrl =
        lat !== null && lng !== null
          ? `https://www.google.com/maps?q=${lat},${lng}`
          : null;

      const linha = aba.addRow({
        codchk,
        registrado_em: this.dataParedeExcel(this.paraIso(c.dhchk)),
        codvend: Number(c.codvend),
        vendedor: c.nomevend ?? '',
        codparc: Number(c.codparc),
        cliente: c.nomeparc ?? '',
        distancia_metros: metros,
        validado: validado ? 'Sim' : 'Não',
        justificativa: c.justif?.trim() ?? '',
        latitude: lat,
        longitude: lng,
        latitude_cliente: latCliente,
        longitude_cliente: lngCliente,
        mapa: mapaUrl ? { text: mapaUrl, hyperlink: mapaUrl } : '',
        possui_foto: foto ? 'Sim' : 'Não',
        foto_capturada_em: this.dataUtcParaBrasiliaExcel(foto?.capturado_em ?? null),
        foto_recebida_em: this.dataUtcParaBrasiliaExcel(foto?.recebido_em ?? null),
        foto_atraso_s: foto?.atraso_segundos ?? null,
        camera: foto
          ? [foto.camera_marca, foto.camera_modelo].filter(Boolean).join(' ')
          : '',
        exif_latitude: foto?.exif_latitude != null ? Number(foto.exif_latitude) : null,
        exif_longitude: foto?.exif_longitude != null ? Number(foto.exif_longitude) : null,
        sha256: foto?.sha256 ?? '',
      });

      linha.getCell('justificativa').alignment = { wrapText: true };
      if (mapaUrl) {
        linha.getCell('mapa').font = { color: { argb: 'FF0F62FE' }, underline: true };
      }
    }

    const buffer = Buffer.from(await livro.xlsx.writeBuffer());
    const hoje = this.dataBrasiliaHoje();
    return { buffer, nome: `checkins-${hoje}.xlsx` };
  }

  private filtroCheckoutsWhere(filtro: {
    codvend?: number;
    de?: string;
    ate?: string;
    cliente?: string;
    vendedor?: string;
  }): Prisma.checkoutsWhereInput {
    const conds: Prisma.checkoutsWhereInput[] = [];

    if (filtro.codvend) {
      conds.push({ codvend: filtro.codvend });
    }

    if (filtro.de || filtro.ate) {
      conds.push({
        registrado_em: {
          ...(filtro.de ? { gte: new Date(`${filtro.de}T00:00:00`) } : {}),
          ...(filtro.ate ? { lt: this.diaSeguinte(filtro.ate) } : {}),
        },
      });
    }

    const cliente = filtro.cliente?.trim();
    if (cliente) {
      const orCliente: Prisma.checkoutsWhereInput[] = [
        { nomeparc: { contains: cliente, mode: 'insensitive' } },
      ];
      if (/^\d{1,9}$/.test(cliente)) {
        orCliente.push({ codparc: Number(cliente) });
      }
      const digits = onlyDigits(cliente);
      if (digits.length >= 4) {
        orCliente.push({ cliente_cnpj: { contains: digits } });
      }
      conds.push({ OR: orCliente });
    }

    const vendedor = filtro.vendedor?.trim();
    if (vendedor) {
      const orVend: Prisma.checkoutsWhereInput[] = [
        { nomevend: { contains: vendedor, mode: 'insensitive' } },
      ];
      if (/^\d{1,9}$/.test(vendedor)) {
        orVend.push({ codvend: Number(vendedor) });
      }
      conds.push({ OR: orVend });
    }

    return conds.length ? { AND: conds } : {};
  }

  /**
   * Check-outs de todos os vendedores (Postgres local), paginados em 50
   * e com busca por cliente e vendedor.
   */
  async checkouts(filtro: ListAdminCheckinsDto) {
    const limit = Math.min(Math.max(filtro.limit ?? 50, 1), 1000);
    const page = Math.max(filtro.page ?? 1, 1);
    const where = this.filtroCheckoutsWhere(filtro);

    const [total, registros] = await Promise.all([
      this.prisma.checkouts.count({ where }),
      this.prisma.checkouts.findMany({
        where,
        orderBy: [{ registrado_em: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    const total_pages = Math.max(1, Math.ceil(total / limit));

    return {
      items: registros.map((c) => ({
        id: Number(c.id),
        registrado_em: c.registrado_em.toISOString(),
        vendedor: { codvend: c.codvend, nome: c.nomevend ?? null },
        cliente: {
          codparc: c.codparc,
          nome: c.nomeparc ?? null,
          cnpj: c.cliente_cnpj ?? null,
          cidade: c.cliente_cidade ?? null,
        },
        observacao: c.observacao,
      })),
      total,
      page,
      limit,
      total_pages,
    };
  }

  /** Planilha Excel (.xlsx) com todos os check-outs filtrados, sem paginação. */
  async exportarCheckoutsExcel(filtro: {
    codvend?: number;
    de?: string;
    ate?: string;
    cliente?: string;
    vendedor?: string;
  }): Promise<{ buffer: Buffer; nome: string }> {
    const where = this.filtroCheckoutsWhere(filtro);
    const registros = await this.prisma.checkouts.findMany({
      where,
      orderBy: [{ registrado_em: 'desc' }, { id: 'desc' }],
    });

    const livro = new ExcelJS.Workbook();
    livro.creator = 'Social Distribuidora';
    livro.created = new Date();

    const aba = livro.addWorksheet('Checkouts');
    aba.columns = [
      { header: 'Código', key: 'id', width: 12 },
      { header: 'Data/Hora', key: 'registrado_em', width: 20, style: { numFmt: 'dd/mm/yyyy hh:mm:ss' } },
      { header: 'Cód. Vendedor', key: 'codvend', width: 15 },
      { header: 'Vendedor', key: 'vendedor', width: 28 },
      { header: 'Cód. Cliente', key: 'codparc', width: 14 },
      { header: 'Cliente', key: 'cliente', width: 38 },
      { header: 'CNPJ/CPF', key: 'cnpj', width: 20 },
      { header: 'Cidade', key: 'cidade', width: 24 },
      { header: 'Observação', key: 'observacao', width: 65 },
    ];

    const cabecalho = aba.getRow(1);
    cabecalho.height = 24;
    cabecalho.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cabecalho.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF111827' },
    };
    cabecalho.alignment = { vertical: 'middle' };

    aba.views = [{ state: 'frozen', ySplit: 1 }];
    aba.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: aba.columns.length },
    };

    for (const c of registros) {
      const linha = aba.addRow({
        id: Number(c.id),
        registrado_em: this.dataUtcParaBrasiliaExcel(c.registrado_em),
        codvend: c.codvend,
        vendedor: c.nomevend ?? '',
        codparc: c.codparc,
        cliente: c.nomeparc ?? '',
        cnpj: c.cliente_cnpj ?? '',
        cidade: c.cliente_cidade ?? '',
        observacao: c.observacao?.trim() ?? '',
      });
      linha.getCell('observacao').alignment = { wrapText: true };
    }

    const buffer = Buffer.from(await livro.xlsx.writeBuffer());
    const hoje = this.dataBrasiliaHoje();
    return { buffer, nome: `checkouts-${hoje}.xlsx` };
  }

  /**
   * Busca `checkin_foto` em blocos para não esbarrar no limite de parâmetros
   * do Postgres quando houver dezenas de milhares de check-ins.
   */
  private async buscarFotosPorCodchk(codchks: number[]) {
    const mapa = new Map<
      number,
      Awaited<ReturnType<PrismaService['checkin_foto']['findMany']>>[number]
    >();
    const BLOCO = 5000;

    for (let i = 0; i < codchks.length; i += BLOCO) {
      const fatia = codchks.slice(i, i + BLOCO);
      const fotos = await this.prisma.checkin_foto.findMany({
        where: { codchk: { in: fatia } },
      });
      for (const f of fotos) mapa.set(f.codchk, f);
    }

    return mapa;
  }

  /** Coordenada válida; '0' ou vazio vira null. */
  private coordenada(bruto: string | number | null | undefined): number | null {
    if (bruto === null || bruto === undefined) return null;
    const n = Number(String(bruto).replace(',', '.').trim());
    if (!Number.isFinite(n) || n === 0) return null;
    return n;
  }

  /**
   * ExcelJS serializa Date usando os getters UTC. Como `dhchk` já vem na hora
   * local do ERP, montar o Date em UTC preserva exatamente o horário na célula
   * independentemente do fuso do servidor.
   */
  private dataParedeExcel(iso: string | null): Date | string | null {
    if (!iso) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(iso);
    if (!m) return iso;
    return new Date(
      Date.UTC(
        Number(m[1]),
        Number(m[2]) - 1,
        Number(m[3]),
        Number(m[4]),
        Number(m[5]),
        Number(m[6]),
      ),
    );
  }

  /** Converte timestamp UTC do Postgres para horário de Brasília (-03:00) no Excel. */
  private dataUtcParaBrasiliaExcel(data: Date | null): Date | null {
    if (!data || Number.isNaN(data.getTime())) return null;
    return new Date(data.getTime() - 3 * 60 * 60 * 1000);
  }

  private dataBrasiliaHoje(): string {
    const agora = new Date(Date.now() - 3 * 60 * 60 * 1000);
    return agora.toISOString().slice(0, 10);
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

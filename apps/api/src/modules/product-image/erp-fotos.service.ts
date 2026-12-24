import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { ArmazenamentoConfigService } from '../armazenamento/armazenamento-config.service';
import { GatewayClient } from '../erp-gateway/gateway.client';
import { LoadRecordsService } from '../erp-gateway/load-records.service';
import { origemGateway } from '../erp-gateway/vendedores-gateway.service';
import { dataHoraErp } from '../catalogo-erp/espelho-produtos.service';
import { LicencaService } from '../../common/licenca/licenca.service';
import { RECURSOS } from '../../common/licenca/recursos.catalog';

export const FOTOS_ERP = {
  /** 'true' liga a cópia. */
  ativo: 'fotos_erp_ativo',
  /**
   * Hora do ERP (dd/mm/aaaa hh:mi:ss) no início da última varredura que
   * terminou sem pendências. Com ele, as próximas rodadas só olham as
   * imagens alteradas desde então.
   */
  marco: 'fotos_erp_marco',
  /** Quando terminou a última varredura completa (ISO). */
  completa: 'fotos_erp_completa',
  /** Gateway a que o marco se refere. */
  origem: 'fotos_erp_origem',
} as const;

/** Acima disso não é foto de catálogo: fica de fora. */
const MAXIMO_BYTES = 10 * 1024 * 1024;
/** Varredura completa ao menos uma vez por dia, mesmo com o marco. */
const VALIDADE_MARCO_MS = 24 * 60 * 60_000;
/** Folga do marco: relógio do ERP e gravações em andamento. */
const FOLGA_MARCO_MS = 60 * 60_000;
/** Páginas de 50 imagens na listagem (até 100 mil imagens por rodada). */
const MAX_PAGINAS_LISTAGEM = 2_000;

/** Produto com imagens alternativas no ERP e a assinatura delas. */
export type Candidata = { codprod: number; assinatura: string };

export type StatusCopia = {
  rodando: boolean;
  iniciado_em: string | null;
  terminado_em: string | null;
  completa: boolean;
  analisadas: number;
  pendentes: number;
  copiadas: number;
  invalidas: number;
  erro: string | null;
};

type ImagemGw = { codigoImagem?: number; nomeArquivo?: string; tipoConteudo?: string };

/** Tipo do arquivo pelos primeiros bytes; null se não for imagem conhecida. */
export function tipoImagem(b: Buffer): string | null {
  if (b.length >= 8 && b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a')
    return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff)
    return 'image/jpeg';
  if (b.length >= 6 && /^GIF8[79]a$/.test(b.subarray(0, 6).toString('latin1')))
    return 'image/gif';
  if (b.length >= 2 && b[0] === 0x42 && b[1] === 0x4d) return 'image/bmp';
  if (
    b.length >= 12 &&
    b.subarray(0, 4).toString('latin1') === 'RIFF' &&
    b.subarray(8, 12).toString('latin1') === 'WEBP'
  )
    return 'image/webp';
  return null;
}

/** Junta as imagens de cada produto numa assinatura estável ("NUIMG:DHALTER,..."). */
export function agruparCandidatas(
  linhas: Record<string, string | null>[],
): Candidata[] {
  const porProduto = new Map<number, string[]>();
  for (const l of linhas) {
    const codprod = Number(l.CODPROD);
    if (!Number.isInteger(codprod) || codprod <= 0) continue;
    const lista = porProduto.get(codprod) ?? [];
    lista.push(`${l.NUIMG ?? ''}:${l.DHALTER ?? ''}`);
    porProduto.set(codprod, lista);
  }
  return [...porProduto.entries()]
    .sort(([a], [b]) => a - b)
    .map(([codprod, imgs]) => ({
      codprod,
      assinatura: imgs.sort().join(',').slice(0, 1000),
    }));
}

/**
 * Copia as imagens dos produtos do ERP para o armazenamento S3 da
 * integração, como `{prefixo}{CODPROD}_{n}.png` (n = 1, 2...), pela API
 * Gateway:
 *
 * - quais produtos têm imagem: loadRecords na entidade padrão
 *   ImagemAlternativaProduto (TGFIMAL), só os produtos ativos;
 * - as imagens: `GET /v1/vendas/produtos/{cod}/imagens-alternativas` e o
 *   download `.../imagens-alternativas/{codigoImagem}` (arquivo original).
 *
 * A foto do cadastro (TGFPRO.IMAGEM) não tem endpoint no Gateway e não é mais
 * copiada: só as imagens alternativas. O arquivo vai como está, com o
 * Content-Type real; o nome segue o padrão `.png` que a loja e o índice já
 * usam. Só envia o produto cuja assinatura das imagens mudou. Trocar de
 * Gateway recomeça a cópia. Produto que perdeu a foto não é apagado do bucket.
 */
@Injectable()
export class ErpFotosService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ErpFotosService.name);
  private timer?: NodeJS.Timeout;
  private execucao: Promise<StatusCopia> | null = null;
  private status: StatusCopia = {
    rodando: false,
    iniciado_em: null,
    terminado_em: null,
    completa: false,
    analisadas: 0,
    pendentes: 0,
    copiadas: 0,
    invalidas: 0,
    erro: null,
  };

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: GatewayClient,
    private readonly lr: LoadRecordsService,
    private readonly armazenamento: ArmazenamentoConfigService,
    @Optional() private readonly licenca?: LicencaService,
  ) {}

  /** Com PRODUTO_IMG_SYNC_MIN, roda a cada N minutos se a cópia estiver ligada. */
  onModuleInit(): void {
    const minutos = Number(process.env.PRODUTO_IMG_SYNC_MIN);
    if (!(minutos > 0)) return;
    const lote = Number(process.env.PRODUTO_IMG_ERP_LOTE) || 5000;
    const rodar = async () => {
      if (!(await this.ativo())) return;
      await this.sincronizar(lote).catch((e: Error) =>
        this.logger.warn(`Cópia de fotos do ERP falhou: ${e.message}`),
      );
    };
    this.timer = setInterval(() => void rodar(), minutos * 60_000);
    this.timer.unref();
    // Dá tempo de o resto da API subir antes da primeira rodada.
    setTimeout(() => void rodar(), 60_000).unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  async ativo(): Promise<boolean> {
    // Sem o recurso liberado, a cópia não roda nem com a chave ligada.
    if (this.licenca && !(await this.licenca.ligado(RECURSOS.FOTOS_SYNC))) return false;
    const l = await this.prisma.settings.findUnique({
      where: { chave: FOTOS_ERP.ativo },
    });
    return l?.valor === 'true';
  }

  async ver() {
    const erp = origemGateway();
    const [ativo, total] = await Promise.all([
      this.ativo(),
      erp
        ? this.prisma.erp_fotos.count({ where: { erp, object_key: { not: null } } })
        : Promise.resolve(0),
    ]);
    return { ativo, erp, total_copiadas: total, ultima: this.status };
  }

  async definirAtivo(ativo: boolean) {
    await this.salvarChave(FOTOS_ERP.ativo, String(ativo));
    return this.ver();
  }

  /** Começa uma rodada em segundo plano (pelo botão do painel). */
  async iniciar(limite?: number) {
    if (!(await this.ativo())) {
      throw new BadRequestException('Ligue a cópia de fotos do ERP antes.');
    }
    if (!(await this.armazenamento.cliente())) {
      throw new BadRequestException(
        'Configure o armazenamento (com a chave de acesso) antes.',
      );
    }
    void this.sincronizar(limite).catch(() => undefined);
    return this.ver();
  }

  /**
   * Uma rodada. Com `limite`, copia no máximo esse tanto de produtos e deixa
   * o resto para a próxima. Rodadas não se sobrepõem.
   */
  sincronizar(limite?: number): Promise<StatusCopia> {
    if (!this.execucao) {
      this.execucao = this.rodar(limite).finally(() => {
        this.execucao = null;
      });
    }
    return this.execucao;
  }

  private async rodar(limite?: number): Promise<StatusCopia> {
    const s: StatusCopia = {
      rodando: true,
      iniciado_em: new Date().toISOString(),
      terminado_em: null,
      completa: false,
      analisadas: 0,
      pendentes: 0,
      copiadas: 0,
      invalidas: 0,
      erro: null,
    };
    this.status = s;

    try {
      const erp = origemGateway();
      if (!erp) throw new Error('API Gateway do Sankhya não configurada.');
      const cliente = await this.armazenamento.cliente();
      if (!cliente) throw new Error('Armazenamento sem chave de acesso.');
      const { produtos } = await this.armazenamento.config();

      const agora = dataHoraErp(new Date(Date.now() - FOLGA_MARCO_MS));
      const marco = await this.marcoValido(erp);
      const candidatas = await this.listar(marco);
      s.analisadas = candidatas.length;

      const conhecidas = new Map(
        (
          await this.prisma.erp_fotos.findMany({
            where: { erp },
            select: { codprod: true, alterado: true },
          })
        ).map((l) => [l.codprod, l]),
      );
      const mudaram = candidatas.filter(
        (c) => conhecidas.get(c.codprod)?.alterado !== c.assinatura,
      );
      const agoraVez = limite ? mudaram.slice(0, limite) : mudaram;
      s.pendentes = mudaram.length;

      for (const c of agoraVez) {
        // O Gateway pode ter sido trocado no painel no meio da rodada.
        if (origemGateway() !== erp) throw new Error('O Gateway mudou durante a cópia.');
        const arquivos = await this.baixar(c.codprod);
        let enviados = 0;
        let primeira: { chave: string; mime: string; bytes: number } | null = null;
        for (const [i, arquivo] of arquivos.entries()) {
          const mime = arquivo.length ? tipoImagem(arquivo) : null;
          if (!mime || arquivo.length > MAXIMO_BYTES) continue;
          const indice = i + 1;
          const chave = `${produtos.prefixo}${c.codprod}_${indice}.png`;
          await cliente.putObject(produtos.bucket, chave, arquivo, arquivo.length, {
            'Content-Type': mime,
          });
          await this.indexar(c.codprod, indice, chave, arquivo.length);
          enviados += arquivo.length;
          primeira ??= { chave, mime, bytes: arquivo.length };
        }
        await this.gravar(erp, c, primeira?.mime ?? null, primeira?.chave ?? null, enviados);
        if (primeira) s.copiadas++;
        else s.invalidas++;
        s.pendentes--;
      }

      if (s.pendentes === 0) {
        await this.salvarChave(FOTOS_ERP.marco, agora);
        if (!marco) {
          await this.salvarChave(FOTOS_ERP.completa, new Date().toISOString());
          await this.salvarChave(FOTOS_ERP.origem, erp);
        }
      }
      s.completa = s.pendentes === 0;
      this.logger.log(
        `Fotos do ERP: ${s.analisadas} analisadas, ${s.copiadas} copiadas, ` +
          `${s.invalidas} inválidas, ${s.pendentes} pendentes` +
          (marco ? ` (alteradas desde ${marco})` : ' (varredura completa)'),
      );
    } catch (e) {
      s.erro = e instanceof Error ? e.message : String(e);
      throw e;
    } finally {
      s.rodando = false;
      s.terminado_em = new Date().toISOString();
    }
    return s;
  }

  private async salvarChave(chave: string, valor: string) {
    await this.prisma.settings.upsert({
      where: { chave },
      create: { chave, valor },
      update: { valor, updated_at: new Date() },
    });
  }

  /** O marco, se a última varredura completa tiver menos de um dia. */
  private async marcoValido(erp: string): Promise<string | null> {
    const linhas = await this.prisma.settings.findMany({
      where: {
        chave: { in: [FOTOS_ERP.marco, FOTOS_ERP.completa, FOTOS_ERP.origem] },
      },
    });
    const v = (k: string) => linhas.find((l) => l.chave === k)?.valor ?? null;
    if (v(FOTOS_ERP.origem) !== erp) return null;
    const marco = v(FOTOS_ERP.marco);
    const completa = Date.parse(v(FOTOS_ERP.completa) ?? '');
    if (!marco || !/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}$/.test(marco) || !completa) {
      return null;
    }
    if (Date.now() - completa > VALIDADE_MARCO_MS) return null;
    return marco;
  }

  /**
   * Produtos ativos com imagem alternativa (todos, ou só os que têm imagem
   * alterada desde o marco, com todas as imagens deles).
   */
  private async listar(marco: string | null): Promise<Candidata[]> {
    const filtroMarco = marco
      ? ` AND this.CODPROD IN (SELECT i.CODPROD FROM TGFIMAL i WHERE i.DHALTER >= TO_DATE(?, 'DD/MM/YYYY HH24:MI:SS'))`
      : '';
    const linhas: Record<string, string | null>[] = [];
    let cursor = { codprod: 0, nuimg: 0 };
    for (let p = 0; p < MAX_PAGINAS_LISTAGEM; p++) {
      const r = await this.lr.pagina(
        {
          fundo: true,
          entidade: 'ImagemAlternativaProduto',
          campos: 'CODPROD,NUIMG,DHALTER',
          expressao:
            `(this.CODPROD > ? OR (this.CODPROD = ? AND this.NUIMG > ?))` +
            ` AND this.CODPROD IN (SELECT pr.CODPROD FROM TGFPRO pr WHERE pr.ATIVO = 'S')` +
            filtroMarco,
          parametros: [
            { valor: cursor.codprod, tipo: 'I' },
            { valor: cursor.codprod, tipo: 'I' },
            { valor: cursor.nuimg, tipo: 'I' },
            ...(marco ? [{ valor: marco, tipo: 'S' as const }] : []),
          ],
          ordem: 'this.CODPROD, this.NUIMG',
        },
        0,
      );
      linhas.push(...r.linhas);
      const ultima = r.linhas[r.linhas.length - 1];
      if (!r.temMais || !ultima) break;
      cursor = { codprod: Number(ultima.CODPROD), nuimg: Number(ultima.NUIMG) };
    }
    return agruparCandidatas(linhas);
  }

  /** Baixa as imagens do produto, na ordem do ERP. A que falha fica de fora. */
  private async baixar(codprod: number): Promise<Buffer[]> {
    const lista = await this.gateway.get<{ imagensAlternativas?: ImagemGw[] }>(
      `/v1/vendas/produtos/${codprod}/imagens-alternativas`,
    );
    const arquivos: Buffer[] = [];
    for (const img of lista?.imagensAlternativas ?? []) {
      const cod = Number(img.codigoImagem);
      if (!Number.isInteger(cod) || cod < 0) continue;
      try {
        const a = await this.gateway.baixar(
          `/v1/vendas/produtos/${codprod}/imagens-alternativas/${cod}`,
        );
        arquivos.push(a.conteudo);
      } catch (e) {
        this.logger.warn(
          `Imagem ${cod} do produto ${codprod} não baixou: ${(e as Error).message}`,
        );
      }
    }
    return arquivos;
  }

  private async gravar(
    erp: string,
    c: Candidata,
    mime: string | null,
    chave: string | null,
    bytesEnviados: number,
  ) {
    const agora = new Date();
    await this.prisma.erp_fotos.upsert({
      where: { codprod: c.codprod },
      create: {
        codprod: c.codprod,
        erp,
        bytes: bytesEnviados,
        alterado: c.assinatura,
        mime,
        object_key: chave,
      },
      update: {
        erp,
        bytes: bytesEnviados,
        alterado: c.assinatura,
        mime,
        object_key: chave,
        copiado_em: agora,
      },
    });
  }

  /** Entra no índice na hora; o sync do bucket confirma depois. */
  private async indexar(codprod: number, indice: number, chave: string, bytes: number) {
    const agora = new Date();
    agora.setMilliseconds(0);
    await this.prisma.product_images.upsert({
      where: { codprod_indice: { codprod, indice } },
      create: {
        codprod,
        indice,
        object_key: chave,
        bytes,
        modificado_em: agora,
        sincronizado_em: agora,
      },
      update: {
        object_key: chave,
        bytes,
        etag: null,
        modificado_em: agora,
        sincronizado_em: agora,
      },
    });
  }
}

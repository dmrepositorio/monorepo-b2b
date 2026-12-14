import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { SankhyaService } from '../sankhya/sankhya.service';
import { ArmazenamentoConfigService } from '../armazenamento/armazenamento-config.service';
import { conexaoErp } from '../erp/erp-config.store';

export const FOTOS_ERP = {
  /** 'true' liga a cópia. */
  ativo: 'fotos_erp_ativo',
  /**
   * Hora do ERP (YYYYMMDDHH24MISS) no início da última varredura completa que
   * terminou sem pendências. Com ele, as próximas rodadas só olham os
   * produtos alterados desde então.
   */
  marco: 'fotos_erp_marco',
  /** Quando terminou a última varredura completa (ISO). */
  completa: 'fotos_erp_completa',
  /** Endereço do ERP a que o marco se refere. */
  origem: 'fotos_erp_origem',
} as const;

/** O Oracle devolve no máximo 2000 bytes por DBMS_LOB.SUBSTR em SQL. */
const PEDACO = 2000;
/** Fotos até este tamanho vão em lote, várias por consulta. */
const LIMITE_LOTE = 72_000;
const PRODUTOS_POR_CONSULTA = 10;
/** Foto grande vai sozinha, em janelas de 50 pedaços (100 KB) por consulta. */
const PEDACOS_POR_JANELA = 50;
/** Acima disso não é foto de catálogo: fica de fora. */
const MAXIMO_BYTES = 10 * 1024 * 1024;
const PAGINA_LISTAGEM = 5000;
/** Varredura completa ao menos uma vez por dia, mesmo com o marco. */
const VALIDADE_MARCO_MS = 24 * 60 * 60_000;

export type Candidata = { codprod: number; bytes: number; alterado: string | null };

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

/**
 * Identifica o ERP em vigor pelo endereço, sem `/service.sbr` e sem barra no
 * fim. Null sem ERP configurado.
 */
export function origemErp(): string | null {
  const url = conexaoErp().url.trim();
  if (!url) return null;
  return url
    .replace(/\/service\.sbr\/*$/i, '')
    .replace(/\/+$/, '')
    .toLowerCase();
}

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

/** Colunas `C0..Cn` com os pedaços em hexadecimal, a partir do pedaço `de`. */
export function colunasPedacos(de: number, quantos: number): string {
  return Array.from({ length: quantos }, (_, i) => {
    const inicio = (de + i) * PEDACO + 1;
    return `RAWTOHEX(DBMS_LOB.SUBSTR(IMAGEM, ${PEDACO}, ${inicio})) C${i}`;
  }).join(', ');
}

function juntarPedacos(linha: Record<string, unknown>, quantos: number): Buffer {
  let hex = '';
  for (let i = 0; i < quantos; i++) {
    const v = linha[`c${i}`];
    if (typeof v === 'string') hex += v;
  }
  return Buffer.from(hex, 'hex');
}

/** Agrupa as candidatas em consultas: até 10 fotos pequenas, ou 1 grande. */
export function montarLotes(lista: Candidata[]): Candidata[][] {
  const lotes: Candidata[][] = [];
  let atual: Candidata[] = [];
  for (const c of lista) {
    if (c.bytes > LIMITE_LOTE) {
      lotes.push([c]);
      continue;
    }
    atual.push(c);
    if (atual.length === PRODUTOS_POR_CONSULTA) {
      lotes.push(atual);
      atual = [];
    }
  }
  if (atual.length) lotes.push(atual);
  return lotes;
}

/**
 * Copia as fotos do cadastro de produtos do ERP (`TGFPRO.IMAGEM`) para o
 * armazenamento S3 da integração, como `{prefixo}{CODPROD}_1.png`.
 *
 * Por que pelo DbExplorer, em pedaços: o endereço `.dbimage` do Sankhya
 * devolve só uma miniatura JPEG (≈5 KB contra 21 KB do original). A consulta
 * em hexadecimal devolve o arquivo inteiro: 10 produtos em ≈0,5 s.
 *
 * O arquivo vai como está, com o Content-Type real (PNG, JPEG...). O nome
 * segue o padrão `.png` que a loja e o índice já usam.
 *
 * Só envia o que mudou (tamanho ou DTALTER diferente da tabela `erp_fotos`).
 * Cada foto guarda o endereço do ERP de origem: trocar de ERP no painel
 * recomeça a cópia, porque o mesmo CODPROD em outro ERP é outro produto.
 * Produto que perdeu a foto no ERP não é apagado do bucket.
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
    private readonly sankhya: SankhyaService,
    private readonly armazenamento: ArmazenamentoConfigService,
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
    const l = await this.prisma.settings.findUnique({
      where: { chave: FOTOS_ERP.ativo },
    });
    return l?.valor === 'true';
  }

  async ver() {
    const erp = origemErp();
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
   * Uma rodada. Com `limite`, copia no máximo esse tanto e deixa o resto para
   * a próxima. Rodadas não se sobrepõem: quem chama durante uma recebe a
   * mesma.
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
      if (this.sankhya.loginSuspenso) {
        throw new Error('Login técnico no ERP suspenso; corrija a integração.');
      }
      const erp = origemErp();
      if (!erp) throw new Error('ERP não configurado.');
      const cliente = await this.armazenamento.cliente();
      if (!cliente) throw new Error('Armazenamento sem chave de acesso.');
      const { produtos } = await this.armazenamento.config();

      const agora = await this.horaErp();
      const marco = await this.marcoValido(erp);
      const candidatas = await this.listar(marco);
      s.analisadas = candidatas.length;

      // Tudo deste ERP, sem `in`: 150 mil códigos passam do limite de
      // parâmetros do Postgres. Foto vinda de outro ERP conta como nova.
      const conhecidas = new Map(
        (
          await this.prisma.erp_fotos.findMany({
            where: { erp },
            select: { codprod: true, bytes: true, alterado: true },
          })
        ).map((l) => [l.codprod, l]),
      );
      const mudaram = candidatas.filter((c) => {
        const k = conhecidas.get(c.codprod);
        return !k || k.bytes !== c.bytes || k.alterado !== c.alterado;
      });
      const agoraVez = limite ? mudaram.slice(0, limite) : mudaram;
      s.pendentes = mudaram.length;

      for (const lote of montarLotes(agoraVez)) {
        // O ERP pode ter sido trocado no painel no meio da rodada.
        if (origemErp() !== erp) throw new Error('O ERP mudou durante a cópia.');
        const arquivos = await this.baixar(lote);
        for (const c of lote) {
          const arquivo = arquivos.get(c.codprod);
          const mime = arquivo?.length ? tipoImagem(arquivo) : null;
          const chave = `${produtos.prefixo}${c.codprod}_1.png`;
          if (arquivo && mime) {
            await cliente.putObject(produtos.bucket, chave, arquivo, arquivo.length, {
              'Content-Type': mime,
            });
            await this.gravar(erp, c, mime, chave, arquivo.length);
            s.copiadas++;
          } else {
            await this.gravar(erp, c, null, null, 0);
            s.invalidas++;
          }
          s.pendentes--;
        }
      }

      // Rodada que não deixou nada para trás avança o marco. A completa
      // também renova a validade dele.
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

  private async horaErp(): Promise<string> {
    const l = await this.sankhya.queryFirst<{ agora: string }>(
      "SELECT TO_CHAR(SYSDATE, 'YYYYMMDDHH24MISS') AS AGORA FROM DUAL",
    );
    if (!l?.agora) throw new Error('Não foi possível ler a hora do ERP.');
    return l.agora;
  }

  private async salvarChave(chave: string, valor: string) {
    await this.prisma.settings.upsert({
      where: { chave },
      create: { chave, valor },
      update: { valor, updated_at: new Date() },
    });
  }

  /**
   * O marco, se a última varredura completa tiver menos de um dia; senão,
   * null e a rodada faz varredura completa.
   */
  private async marcoValido(erp: string): Promise<string | null> {
    const linhas = await this.prisma.settings.findMany({
      where: {
        chave: { in: [FOTOS_ERP.marco, FOTOS_ERP.completa, FOTOS_ERP.origem] },
      },
    });
    const v = (k: string) => linhas.find((l) => l.chave === k)?.valor ?? null;
    // Marco de outro ERP não vale: a primeira rodada no ERP novo é completa.
    if (v(FOTOS_ERP.origem) !== erp) return null;
    const marco = v(FOTOS_ERP.marco);
    const completa = Date.parse(v(FOTOS_ERP.completa) ?? '');
    if (!marco || !/^\d{14}$/.test(marco) || !completa) return null;
    if (Date.now() - completa > VALIDADE_MARCO_MS) return null;
    return marco;
  }

  /** Produtos ativos com foto, em páginas por CODPROD. */
  private async listar(marco: string | null): Promise<Candidata[]> {
    // Uma hora de folga: relógio do ERP e transações abertas no marco.
    const filtroMarco = marco
      ? ` AND DTALTER >= TO_DATE('${marco}', 'YYYYMMDDHH24MISS') - 1/24`
      : '';
    const lista: Candidata[] = [];
    let depois = 0;
    for (;;) {
      const linhas = await this.sankhya.query<{
        codprod: number | string;
        bytes: number | string | null;
        alterado: string | null;
      }>(
        `SELECT * FROM (
           SELECT CODPROD, DBMS_LOB.GETLENGTH(IMAGEM) AS BYTES,
                  TO_CHAR(DTALTER, 'YYYYMMDDHH24MISS') AS ALTERADO
             FROM TGFPRO
            WHERE ATIVO = 'S' AND IMAGEM IS NOT NULL AND CODPROD > ${depois}${filtroMarco}
            ORDER BY CODPROD
         ) WHERE ROWNUM <= ${PAGINA_LISTAGEM}`,
      );
      for (const l of linhas) {
        const bytes = Number(l.bytes);
        if (bytes > 0 && bytes <= MAXIMO_BYTES) {
          lista.push({ codprod: Number(l.codprod), bytes, alterado: l.alterado ?? null });
        }
      }
      if (linhas.length < PAGINA_LISTAGEM) break;
      depois = Number(linhas[linhas.length - 1].codprod);
    }
    return lista;
  }

  /** Baixa as fotos de um lote. Foto grande vem em várias consultas. */
  private async baixar(lote: Candidata[]): Promise<Map<number, Buffer>> {
    const arquivos = new Map<number, Buffer>();
    if (lote.length === 1 && lote[0].bytes > LIMITE_LOTE) {
      const { codprod, bytes } = lote[0];
      const total = Math.ceil(bytes / PEDACO);
      const partes: Buffer[] = [];
      for (let de = 0; de < total; de += PEDACOS_POR_JANELA) {
        const quantos = Math.min(PEDACOS_POR_JANELA, total - de);
        const l = await this.sankhya.queryFirst<Record<string, unknown>>(
          `SELECT ${colunasPedacos(de, quantos)} FROM TGFPRO WHERE CODPROD = ${codprod}`,
        );
        if (!l) return arquivos;
        partes.push(juntarPedacos(l, quantos));
      }
      arquivos.set(codprod, Buffer.concat(partes));
      return arquivos;
    }

    const quantos = Math.ceil(Math.max(...lote.map((c) => c.bytes)) / PEDACO);
    const codigos = lote.map((c) => Number(c.codprod)).join(', ');
    const linhas = await this.sankhya.query<Record<string, unknown>>(
      `SELECT CODPROD, ${colunasPedacos(0, quantos)} FROM TGFPRO WHERE CODPROD IN (${codigos})`,
    );
    for (const l of linhas) {
      arquivos.set(Number(l.codprod), juntarPedacos(l, quantos));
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
      create: { codprod: c.codprod, erp, bytes: c.bytes, alterado: c.alterado, mime, object_key: chave },
      update: { erp, bytes: c.bytes, alterado: c.alterado, mime, object_key: chave, copiado_em: agora },
    });
    if (!chave) return;
    // Entra no índice na hora; o sync do bucket confirma depois.
    agora.setMilliseconds(0);
    await this.prisma.product_images.upsert({
      where: { codprod_indice: { codprod: c.codprod, indice: 1 } },
      create: {
        codprod: c.codprod,
        indice: 1,
        object_key: chave,
        bytes: bytesEnviados,
        modificado_em: agora,
        sincronizado_em: agora,
      },
      update: {
        object_key: chave,
        bytes: bytesEnviados,
        etag: null,
        modificado_em: agora,
        sincronizado_em: agora,
      },
    });
  }
}

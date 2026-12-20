import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ProductService } from '../product/product.service';
import { ComercialErpService } from '../erp-gateway/comercial-erp.service';
import { ItemPedido, OpenRouterClient } from './openrouter.client';
import { LINHAS_MAXIMAS } from './planilha';

type Produto = Awaited<ReturnType<ProductService['search']>>['produtos'][number];

export type Situacao = 'encontrado' | 'duvida' | 'nao_encontrado';

export type ItemOrcamento = ItemPedido & {
  situacao: Situacao;
  produto: Produto | null;
  /** Os candidatos, quando é dúvida. */
  opcoes: Produto[];
  /** Por que o item ficou assim, quando não é óbvio (outra marca, inativo). */
  nota?: string | null;
};

type Trabalho = {
  id: string;
  dono: number;
  /** Nome do arquivo (ou "Pedido colado"), para o vendedor achar depois. */
  nome: string;
  codparc: number | null;
  criadoEm: number;
  status: 'lendo' | 'buscando' | 'pronto' | 'erro';
  erro: string | null;
  /** Itens que o modelo achou no pedido. */
  total: number;
  /** Quantos já passaram pela busca. */
  feitos: number;
  itens: ItemOrcamento[];
};

/**
 * Linhas por chamada ao modelo. Cada lote leva ~15s (80 linhas levavam 27s),
 * então os lotes vão em paralelo: 582 linhas eram 3,5 min em série.
 */
const LOTE_MODELO = 40;
const LOTES_SIMULTANEOS = 6;
/** Buscas simultâneas no Sankhya — cada uma custa ~1s de Oracle. */
const BUSCAS_SIMULTANEAS = 4;
const OPCOES = 5;
/**
 * Candidatos de uma busca por código. A busca traz os similares junto e em
 * ordem de descrição: o produto do código pode vir em 12º (F000ZS0210 vem
 * depois de onze bobinas alternativas).
 */
const CANDIDATOS_POR_CODIGO = 40;
const VALIDADE_MS = 60 * 60 * 1000;
const LISTAS_NA_TELA = 30;

/**
 * Agente de orçamento: o vendedor cola o pedido (ou a planilha) do cliente e
 * recebe cada item com produto e preço.
 *
 * O modelo só separa o texto em itens; quem acha o produto é a mesma busca da
 * tela de Produtos, com o preço do cliente. Um item é "encontrado" quando o
 * código bate exato em um produto só, ou quando a busca traz um único
 * produto. Mais de um vira "dúvida", com as opções — o agente não escolhe.
 *
 * 500 itens levam minutos, então roda em segundo plano e a tela consulta o
 * progresso. O orçamento vai para `orcamentos_agente` assim que começa: o
 * vendedor pode sair da tela, e ele aparece na lista quando ficar pronto. O
 * progresso fica em memória; se a API reiniciar no meio, retoma na subida.
 */
@Injectable()
export class OrcamentoAgenteService implements OnApplicationBootstrap {
  private readonly logger = new Logger(OrcamentoAgenteService.name);
  private readonly trabalhos = new Map<string, Trabalho>();

  constructor(
    private readonly modelo: OpenRouterClient,
    private readonly produtos: ProductService,
    private readonly erp: ComercialErpService,
    private readonly prisma: PrismaService,
  ) {}

  async criar(params: {
    dono: number;
    nome: string;
    linhas: string[];
    codemp: number;
    codparc?: number;
  }): Promise<{ id: string }> {
    if (params.linhas.length === 0) {
      throw new BadRequestException('Cole o pedido ou anexe a planilha.');
    }
    if (params.linhas.length > LINHAS_MAXIMAS) {
      throw new BadRequestException(
        `O pedido passa de ${LINHAS_MAXIMAS} linhas. Divida em partes.`,
      );
    }

    this.limparVencidos();

    const id = randomUUID();
    await this.prisma.orcamentos_agente.create({
      data: {
        id,
        user_id: BigInt(params.dono),
        nome: params.nome,
        codparc: params.codparc ?? null,
        codemp: params.codemp,
        linhas: params.linhas,
        status: 'processando',
      },
    });

    this.iniciar({ id, criadoEm: Date.now(), ...params });
    return { id };
  }

  /** Retoma os que estavam rodando quando a API parou. */
  async onApplicationBootstrap() {
    const pendentes = await this.prisma.orcamentos_agente.findMany({
      where: { status: 'processando' },
    });
    for (const o of pendentes) {
      this.logger.log(`Retomando o orçamento ${o.id}.`);
      this.iniciar({
        id: o.id,
        criadoEm: o.created_at.getTime(),
        dono: Number(o.user_id),
        nome: o.nome,
        linhas: (o.linhas as string[] | null) ?? [],
        codemp: o.codemp ?? 1,
        codparc: o.codparc ?? undefined,
      });
    }
  }

  private iniciar(params: {
    id: string;
    criadoEm: number;
    dono: number;
    nome: string;
    linhas: string[];
    codemp: number;
    codparc?: number;
  }) {
    const trabalho: Trabalho = {
      id: params.id,
      dono: params.dono,
      nome: params.nome,
      codparc: params.codparc ?? null,
      criadoEm: params.criadoEm,
      status: 'lendo',
      erro: null,
      total: 0,
      feitos: 0,
      itens: [],
    };
    this.trabalhos.set(trabalho.id, trabalho);

    void this.processar(trabalho, params).catch(async (erro) => {
      trabalho.status = 'erro';
      trabalho.erro = String(
        erro?.response?.message ?? erro?.message ?? 'Falha no agente.',
      );
      this.logger.error(`Orçamento ${trabalho.id} falhou: ${trabalho.erro}`);
      await this.prisma.orcamentos_agente
        .update({
          where: { id: trabalho.id },
          data: { status: 'erro', erro: trabalho.erro, linhas: Prisma.DbNull },
        })
        .catch((e) => this.logger.error(`Sem gravar a falha: ${e?.message}`));
    });
  }

  async consultar(id: string, dono: number) {
    const trabalho = this.trabalhos.get(id);
    if (trabalho && trabalho.dono === dono) {
      const { dono: _dono, criadoEm: _criadoEm, ...resto } = trabalho;
      return resto;
    }

    // Trabalho de outro vendedor responde igual a inexistente.
    const salvo = await this.prisma.orcamentos_agente.findFirst({
      where: { id, user_id: BigInt(dono) },
    });
    if (!salvo) {
      throw new NotFoundException('Orçamento não encontrado.');
    }
    const itens = salvo.itens as unknown as ItemOrcamento[];
    // `processando` sem trabalho em memória: a API acabou de subir e vai retomar.
    const status =
      salvo.status === 'processando' ? ('lendo' as const) : (salvo.status as 'pronto' | 'erro');
    return {
      id: salvo.id,
      nome: salvo.nome,
      codparc: salvo.codparc,
      status,
      erro: salvo.erro,
      total: itens.length,
      feitos: itens.length,
      itens,
    };
  }

  /**
   * Os orçamentos do vendedor, do mais novo ao mais velho, inclusive os que
   * ainda estão rodando e os que falharam. Só o resumo — os itens vêm ao abrir.
   */
  async listar(dono: number) {
    // Conta no Postgres: trazer o JSON de 500 itens de cada lista só para
    // contar pesaria mais que a lista inteira.
    const salvos = await this.prisma.$queryRaw<
      {
        id: string;
        nome: string;
        codparc: number | null;
        status: string;
        created_at: Date;
        itens: number;
        encontrados: number;
      }[]
    >`
      select id::text, nome, codparc, status, created_at,
             jsonb_array_length(itens)::int as itens,
             (select count(*)::int from jsonb_array_elements(itens) i
               where i->>'situacao' = 'encontrado') as encontrados
        from orcamentos_agente
       where user_id = ${BigInt(dono)}
       order by created_at desc
       limit ${LISTAS_NA_TELA}`;

    return salvos.map((s) => {
      const rodando = s.status === 'processando' ? this.trabalhos.get(s.id) : undefined;
      return {
        id: s.id,
        nome: s.nome,
        codparc: s.codparc,
        status:
          s.status === 'processando'
            ? (rodando?.status ?? 'lendo')
            : (s.status as 'pronto' | 'erro'),
        criado_em: s.created_at,
        itens: s.itens,
        encontrados: s.encontrados,
      };
    });
  }

  private async processar(
    trabalho: Trabalho,
    params: { linhas: string[]; codemp: number; codparc?: number },
  ) {
    const numeradas = params.linhas.map((texto, i) => ({
      numero: i + 1,
      texto: texto.slice(0, 300),
    }));

    const lotes: (typeof numeradas)[] = [];
    for (let i = 0; i < numeradas.length; i += LOTE_MODELO) {
      lotes.push(numeradas.slice(i, i + LOTE_MODELO));
    }

    // Na leitura, total/feitos contam lotes: a barra da tela anda já aqui.
    trabalho.total = lotes.length;
    const lidos: ItemPedido[][] = new Array(lotes.length);
    let proximoLote = 0;
    const ler = async () => {
      while (proximoLote < lotes.length) {
        const i = proximoLote++;
        lidos[i] = await this.modelo.extrairItens(lotes[i]);
        trabalho.feitos++;
      }
    };
    await Promise.all(Array.from({ length: LOTES_SIMULTANEOS }, () => ler()));
    const itens = lidos.flat();

    trabalho.total = itens.length;
    trabalho.feitos = 0;
    trabalho.status = 'buscando';

    // Resultado na ordem do pedido, mesmo com as buscas terminando fora dela.
    const resultado: (ItemOrcamento | undefined)[] = new Array(itens.length);
    let proximo = 0;
    const trabalhar = async () => {
      while (proximo < itens.length) {
        const i = proximo++;
        resultado[i] = await this.resolver(itens[i], params);
        trabalho.feitos++;
        trabalho.itens = resultado.filter((r): r is ItemOrcamento => !!r);
      }
    };
    await Promise.all(
      Array.from({ length: BUSCAS_SIMULTANEAS }, () => trabalhar()),
    );

    await this.prisma.orcamentos_agente.update({
      where: { id: trabalho.id },
      data: {
        itens: trabalho.itens as any,
        status: 'pronto',
        linhas: Prisma.DbNull,
      },
    });
    trabalho.status = 'pronto';
  }

  /**
   * Código primeiro; sem resultado por código, tenta a descrição.
   *
   * Cada tentativa só entra quando a anterior não achou nada:
   * - o código sem o que vem depois do espaço ("6PK2870 ELITE", "STA7508
   *   STD"): o cliente põe linha ou medida junto e a busca exige cada palavra;
   * - a descrição com a marca, depois sem ela. Sem a marca pedida o resultado
   *   é sempre dúvida: o agente não troca de marca pelo vendedor;
   * - a descrição mais curta (ver encurtadas): o modelo às vezes descreve
   *   demais ("RETENTOR MOTOR FIRE 1.4 8V") e cada palavra tem de bater.
   *   Também é sempre dúvida — é um match mais solto.
   * - com marca, a peça (uma ou duas palavras) e a marca: "PALHETA PARABRISA
   *   TIGER" não acha "PALHETA LIMPADOR (15 POLEGADAS)", mas "PALHETA TIGER"
   *   acha as da TIGERAUTO. Dúvida, com as opções da marca.
   * Nada achado e com código, confere se ele existe inativo no cadastro.
   */
  private async resolver(
    item: ItemPedido,
    params: { codemp: number; codparc?: number },
  ): Promise<ItemOrcamento> {
    try {
      const codigo = item.codigo?.trim() ?? '';
      if (codigo) {
        const r = await this.classificar(item, codigo, params, true);
        if (r.situacao !== 'nao_encontrado') return r;

        const nucleo = codigo.split(/\s+/)[0];
        if (nucleo !== codigo) {
          const r2 = await this.classificar(item, nucleo, params, true);
          if (r2.situacao !== 'nao_encontrado') return r2;
        }
      }

      const descricao = item.descricao ? limparDescricao(item.descricao) : '';
      if (descricao) {
        if (item.marca) {
          const r = await this.classificar(item, `${descricao} ${item.marca}`, params, false);
          if (r.situacao !== 'nao_encontrado') return r;
        }

        const r = await this.classificar(item, descricao, params, false);
        if (r.situacao !== 'nao_encontrado') {
          if (!item.marca) return r;
          return this.comoDuvida(r, `Sem ${item.marca}; opções de outra marca.`);
        }

        for (const curta of encurtadas(descricao)) {
          const r2 = await this.classificar(item, curta, params, false);
          if (r2.situacao !== 'nao_encontrado') {
            return this.comoDuvida(r2, `Parecidos com "${curta}"; confira o modelo.`);
          }
        }

        if (item.marca) {
          for (const peca of pecaDaMarca(descricao)) {
            const r2 = await this.classificar(item, `${peca} ${item.marca}`, params, false);
            if (r2.situacao !== 'nao_encontrado') {
              return this.comoDuvida(r2, `${peca} da ${item.marca}; confira o modelo.`);
            }
          }
        }
      }

      const inativos = codigo ? await this.erp.inativosComCodigo(codigo) : [];
      return {
        ...item,
        situacao: 'nao_encontrado',
        produto: null,
        opcoes: [],
        nota: inativos.length
          ? `Existe inativo no cadastro: ${inativos
              .map((p) => `#${p.codprod} ${p.referencia ?? ''}`.trim())
              .join(', ')}.`
          : null,
      };
    } catch (erro: any) {
      // Uma busca que falha não derruba as outras 499.
      this.logger.warn(`Busca de "${item.codigo ?? item.descricao}" falhou: ${erro?.message}`);
      return { ...item, situacao: 'nao_encontrado', produto: null, opcoes: [] };
    }
  }

  /** Achado por um caminho solto: o vendedor escolhe, nunca o agente. */
  private comoDuvida(r: ItemOrcamento, nota: string): ItemOrcamento {
    return {
      ...r,
      situacao: 'duvida',
      produto: null,
      opcoes: r.produto ? [r.produto] : r.opcoes,
      nota,
    };
  }

  private async classificar(
    item: ItemPedido,
    termo: string,
    params: { codemp: number; codparc?: number },
    porCodigo: boolean,
  ): Promise<ItemOrcamento> {
    // A busca exige 2 caracteres; código de 1 dígito não acha nada útil.
    const lista =
      termo.trim().length < 2
        ? []
        : (
            await this.produtos.search({
              termo: termo.slice(0, 60),
              codemp: params.codemp,
              codparc: params.codparc,
              limit: porCodigo ? CANDIDATOS_POR_CODIGO : OPCOES + 1,
            })
          ).produtos;

    if (lista.length === 0) {
      return { ...item, situacao: 'nao_encontrado', produto: null, opcoes: [] };
    }
    if (lista.length === 1) {
      return { ...item, situacao: 'encontrado', produto: lista[0], opcoes: [] };
    }

    // Busca por código traz os similares junto; se só um bate exato, é ele.
    if (porCodigo) {
      const exatos = await this.erp.codigosExatos(
        termo,
        lista.map((p) => p.codprod),
      );
      if (exatos.length === 1) {
        const produto = lista.find((p) => p.codprod === exatos[0])!;
        return { ...item, situacao: 'encontrado', produto, opcoes: [] };
      }
    }

    return {
      ...item,
      situacao: 'duvida',
      produto: null,
      opcoes: lista.slice(0, OPCOES),
    };
  }

  private limparVencidos() {
    const limite = Date.now() - VALIDADE_MS;
    for (const [id, t] of this.trabalhos) {
      if (t.criadoEm < limite) this.trabalhos.delete(id);
    }
  }
}

/**
 * A descrição como a busca precisa: cada palavra tem de estar no produto.
 * Barra vira espaço ("FOX/POLO/GOL" só bateria escrito igual), o ponto da
 * abreviação sai ("ESTAB." não acha "ESTABILIZADORA"; "1.6" fica) e palavra
 * de uma letra cai ("C/ANEL" deixava um "C" que casa com qualquer coisa).
 */
export function limparDescricao(descricao: string): string {
  return descricao
    .replace(/[/,;]+/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/\.+$/, ''))
    .filter((w) => w.length > 1)
    .join(' ');
}

/**
 * Versões mais curtas da descrição, da mais fiel à mais solta. Ficam sempre
 * as duas primeiras palavras, que são a peça ("ANEL SEGMENTO", "KIT COIFA" —
 * só "KIT" achava emblema), e a última, que costuma ser o veículo: cortar do
 * fim fazia "BOIA TANQUE FIESTA" virar "BOIA TANQUE" e trazer boia de
 * caminhão. Por último, cortes do fim que deixam quatro palavras ou mais,
 * para quando a última é ano ou motor.
 */
export function encurtadas(descricao: string): string[] {
  const p = descricao.split(' ').filter(Boolean);
  if (p.length <= 3) return [];
  const ultima = p[p.length - 1];
  const versoes: string[] = [];
  for (let n = p.length - 1; n >= 3; n--) versoes.push([...p.slice(0, n - 1), ultima].join(' '));
  for (let n = p.length - 1; n >= 4; n--) versoes.push(p.slice(0, n).join(' '));
  return [...new Set(versoes)].filter((v) => v !== descricao);
}

/**
 * A peça, para buscar só com a marca: as duas primeiras palavras e, depois,
 * a primeira. "PALHETA PARABRISA" não está no cadastro; "PALHETA", sim.
 */
export function pecaDaMarca(descricao: string): string[] {
  const p = descricao.split(' ').filter(Boolean);
  const versoes = [p.slice(0, 2).join(' '), p[0] ?? ''];
  // A descrição inteira com a marca já foi tentada antes.
  return [...new Set(versoes)].filter((v) => v.length > 1 && v !== descricao);
}

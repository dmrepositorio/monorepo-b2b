import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { ProductService } from '../product/product.service';
import { SankhyaRepository } from '../sankhya/sankhya.repository';
import { ItemPedido, OpenRouterClient } from './openrouter.client';
import { LINHAS_MAXIMAS } from './planilha';

type Produto = Awaited<ReturnType<ProductService['search']>>['produtos'][number];

export type Situacao = 'encontrado' | 'duvida' | 'nao_encontrado';

export type ItemOrcamento = ItemPedido & {
  situacao: Situacao;
  produto: Produto | null;
  /** Os candidatos, quando é dúvida. */
  opcoes: Produto[];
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
 * progresso. O trabalho em andamento fica em memória (uma reinicialização da
 * API só obriga a mandar de novo); pronto, vai para `orcamentos_agente`, e o
 * vendedor reabre a lista para montar o pedido.
 */
@Injectable()
export class OrcamentoAgenteService {
  private readonly logger = new Logger(OrcamentoAgenteService.name);
  private readonly trabalhos = new Map<string, Trabalho>();

  constructor(
    private readonly modelo: OpenRouterClient,
    private readonly produtos: ProductService,
    private readonly repo: SankhyaRepository,
    private readonly prisma: PrismaService,
  ) {}

  criar(params: {
    dono: number;
    nome: string;
    linhas: string[];
    codemp: number;
    codparc?: number;
  }): { id: string } {
    if (params.linhas.length === 0) {
      throw new BadRequestException('Cole o pedido ou anexe a planilha.');
    }
    if (params.linhas.length > LINHAS_MAXIMAS) {
      throw new BadRequestException(
        `O pedido passa de ${LINHAS_MAXIMAS} linhas. Divida em partes.`,
      );
    }

    this.limparVencidos();

    const trabalho: Trabalho = {
      id: randomUUID(),
      dono: params.dono,
      nome: params.nome,
      codparc: params.codparc ?? null,
      criadoEm: Date.now(),
      status: 'lendo',
      erro: null,
      total: 0,
      feitos: 0,
      itens: [],
    };
    this.trabalhos.set(trabalho.id, trabalho);

    void this.processar(trabalho, params).catch((erro) => {
      trabalho.status = 'erro';
      trabalho.erro =
        erro?.response?.message ?? erro?.message ?? 'Falha no agente.';
      this.logger.error(`Orçamento ${trabalho.id} falhou: ${trabalho.erro}`);
    });

    return { id: trabalho.id };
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
    return {
      id: salvo.id,
      nome: salvo.nome,
      codparc: salvo.codparc,
      status: 'pronto' as const,
      erro: null,
      total: itens.length,
      feitos: itens.length,
      itens,
    };
  }

  /**
   * Os orçamentos do vendedor, do mais novo ao mais velho: os que ainda estão
   * rodando e os salvos. Só o resumo — os itens vêm ao abrir um.
   */
  async listar(dono: number) {
    const rodando = [...this.trabalhos.values()]
      .filter(
        (t) => t.dono === dono && (t.status === 'lendo' || t.status === 'buscando'),
      )
      .sort((a, b) => b.criadoEm - a.criadoEm)
      .map((t) => ({
        id: t.id,
        nome: t.nome,
        codparc: t.codparc,
        status: t.status,
        criado_em: new Date(t.criadoEm),
        itens: t.total,
        encontrados: 0,
      }));

    // Conta no Postgres: trazer o JSON de 500 itens de cada lista só para
    // contar pesaria mais que a lista inteira.
    const salvos = await this.prisma.$queryRaw<
      {
        id: string;
        nome: string;
        codparc: number | null;
        created_at: Date;
        itens: number;
        encontrados: number;
      }[]
    >`
      select id::text, nome, codparc, created_at,
             jsonb_array_length(itens)::int as itens,
             (select count(*)::int from jsonb_array_elements(itens) i
               where i->>'situacao' = 'encontrado') as encontrados
        from orcamentos_agente
       where user_id = ${BigInt(dono)}
       order by created_at desc
       limit ${LISTAS_NA_TELA}`;

    return [
      ...rodando,
      ...salvos.map((s) => ({
        id: s.id,
        nome: s.nome,
        codparc: s.codparc,
        status: 'pronto' as const,
        criado_em: s.created_at,
        itens: s.itens,
        encontrados: s.encontrados,
      })),
    ];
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

    await this.prisma.orcamentos_agente.create({
      data: {
        id: trabalho.id,
        user_id: BigInt(trabalho.dono),
        nome: trabalho.nome,
        codparc: trabalho.codparc,
        itens: trabalho.itens as any,
      },
    });
    trabalho.status = 'pronto';
  }

  /** Código primeiro; sem resultado por código, tenta a descrição. */
  private async resolver(
    item: ItemPedido,
    params: { codemp: number; codparc?: number },
  ): Promise<ItemOrcamento> {
    try {
      if (item.codigo) {
        const r = await this.classificar(item, item.codigo, params, true);
        if (r.situacao !== 'nao_encontrado' || !item.descricao) return r;
      }
      return await this.classificar(item, item.descricao!, params, false);
    } catch (erro: any) {
      // Uma busca que falha não derruba as outras 499.
      this.logger.warn(`Busca de "${item.codigo ?? item.descricao}" falhou: ${erro?.message}`);
      return { ...item, situacao: 'nao_encontrado', produto: null, opcoes: [] };
    }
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
      const exatos = await this.repo.codigosExatos(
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

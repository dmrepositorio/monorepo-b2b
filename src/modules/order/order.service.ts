import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  Pedido,
  PedidoItem,
  SankhyaRepository,
} from '../sankhya/sankhya.repository';
import { SankhyaService } from '../sankhya/sankhya.service';
import { CreateOrderDto } from './dto/create-order.dto';

/**
 * Valores que os 64 pedidos reais deste vendedor usam na TGFCAB. Não são
 * chute: saíram de `group by` sobre os pedidos já gravados com a TOP 1000.
 */
const TOP_ORCAMENTO = 1000;
const CODNAT = 6010101;
const CODCENCUS = 1302007;

/// STATUSNOTA do Sankhya. Só três aparecem em pedido nesta base.
const STATUS: Record<string, string> = {
  A: 'Aberto',
  L: 'Liberado',
  P: 'Pendente',
};

@Injectable()
export class OrderService {
  constructor(
    private readonly repo: SankhyaRepository,
    private readonly sankhya: SankhyaService,
  ) {}

  /**
   * Cria o pedido no ERP: cabeçalho pelo CACSP.incluirNota, depois um
   * CACSP.incluirAlterarItemNota por item.
   *
   * Os impostos NÃO são enviados. A API antiga calculava ICMS/ST por conta e
   * mandava prontos; aqui o próprio CACSP calcula, que é a razão de usar o
   * serviço do ERP em vez de INSERT.
   *
   * Não confirma a nota: nasce em aberto, para o vendedor conferir.
   */
  async create(dto: CreateOrderDto) {
    const top = await this.repo.findTopVigente(TOP_ORCAMENTO);

    if (!top) {
      throw new BadRequestException(
        `Tipo de operação ${TOP_ORCAMENTO} não está ativo no ERP.`,
      );
    }

    const cabecalho = await this.sankhya.invokeCom('CACSP.incluirNota', {
      nota: {
        cabecalho: this.campos({
          NUNOTA: '',
          DTNEG: this.hoje(),
          CODPARC: dto.codparc,
          CODEMP: dto.codemp,
          CODEMPNEGOC: dto.codemp,
          CODVEND: dto.codvend,
          CODTIPOPER: TOP_ORCAMENTO,
          DHTIPOPER: top.dhalter,
          CODTIPVENDA: dto.codtipvenda,
          TIPMOV: 'P',
          CODNAT,
          CODCENCUS,
          TIPFRETE: dto.tipfrete ?? 'S',
        }),
      },
    });

    const nunota = Number(cabecalho?.pk?.NUNOTA?.$ ?? cabecalho?.pk?.NUNOTA);

    if (!nunota) {
      throw new BadRequestException('O ERP não devolveu o número do pedido.');
    }

    for (const item of dto.itens) {
      const dados = await this.repo.findDadosItem(item.codprod, dto.codemp);
      const codlocal = item.codlocal ?? dados?.codlocal ?? undefined;

      await this.sankhya.invokeCom('CACSP.incluirAlterarItemNota', {
        nota: {
          // Cru, não `{ $: valor }`: embrulhado, o ERP responde
          // "É necessário informar o atributo 'NUNOTA'".
          NUNOTA: nunota,
          itens: {
            item: this.campos({
              NUNOTA: nunota,
              CODPROD: item.codprod,
              QTDNEG: item.quantidade,
              VLRUNIT: item.valor_unitario,
              VLRTOT: this.arredonda(item.quantidade * item.valor_unitario),
              CODLOCALORIG: codlocal,
              CODVOL: dados?.codvol?.trim(),
              // Obrigatórios pela TOP, mesmo zerados: sem eles o ERP recusa
              // com "O campo 'Perc. desconto' deve ser informado.".
              VLRDESC: 0,
              PERCDESC: 0,
              SEQUENCIA: '',
            }),
          },
        },
      });
    }

    // O frete NÃO passa pelo CACSP. Medido: com o valor no cabecalho do
    // incluirNota (string com ponto, número, e também num update posterior) o
    // serviço responde status 1 e a TGFCAB fica com VLRFRETE = 0; com vírgula
    // ele recusa. O saveRecord grava de verdade — por isso vai separado, e
    // depois dos itens, para não perder o valor num recálculo da nota.
    if (dto.vlrfrete) {
      await this.sankhya.saveRecord(
        'CabecalhoNota',
        { VLRFRETE: dto.vlrfrete },
        { NUNOTA: nunota },
      );
    }

    const pedido = await this.findByNunota(nunota);

    return {
      ...pedido,
      // O ERP grava o pedido e AVISA que ele ficou retido — não é erro, e por
      // isso passa despercebido. Sem devolver isso, o vendedor sai da tela
      // achando que vendeu, quando o pedido depende de liberação de crédito.
      avisos: this.avisos(cabecalho),
      bloqueado: !!cabecalho?.liberacoes,
    };
  }

  /** `avisos.aviso` vem como objeto quando é um só e como lista quando é mais. */
  private avisos(resposta: Record<string, any>): string[] {
    const bruto = resposta?.avisos?.aviso;
    if (!bruto) return [];

    const lista = Array.isArray(bruto) ? bruto : [bruto];

    return lista
      .map((a) => String(a?.$ ?? a).trim())
      .filter((a) => a.length > 0);
  }

  /** O Sankhya espera cada campo como `{ $: valor }`. */
  private campos(valores: Record<string, string | number | undefined>) {
    const saida: Record<string, { $: string }> = {};
    for (const [nome, valor] of Object.entries(valores)) {
      if (valor === null || valor === undefined) continue;
      saida[nome] = { $: String(valor) };
    }
    return saida;
  }

  private hoje() {
    const agora = new Date();
    const dia = String(agora.getDate()).padStart(2, '0');
    const mes = String(agora.getMonth() + 1).padStart(2, '0');
    return `${dia}/${mes}/${agora.getFullYear()}`;
  }

  private arredonda(valor: number) {
    return Math.round(valor * 100) / 100;
  }

  async findBySeller(codvend: number, limit?: number) {
    const pedidos = await this.repo.findPedidosBySeller(codvend, limit);
    return pedidos.map((p) => this.format(p));
  }

  async findByCustomer(codparc: number, limit?: number) {
    const pedidos = await this.repo.findPedidosByCustomer(codparc, limit);
    return pedidos.map((p) => this.format(p));
  }

  async findByNunota(nunota: number) {
    const pedido = await this.repo.findPedidoByNunota(nunota);

    if (!pedido) throw new NotFoundException('Pedido não encontrado');

    const itens = await this.repo.findItensByNunota(nunota);

    return {
      ...this.format(pedido),
      itens: itens.map((i) => this.formatItem(i)),
    };
  }

  private format(pedido: Pedido) {
    return {
      nunota: Number(pedido.nunota),
      // NUMNOTA 0 = ainda não faturado; devolver 0 confundiria na tela.
      numnota: Number(pedido.numnota) || null,
      dtneg: pedido.dtneg,
      codparc: pedido.codparc,
      nomeparc: pedido.nomeparc,
      valor: Number(pedido.vlrnota ?? 0),
      status: pedido.statusnota,
      status_desc: STATUS[pedido.statusnota ?? ''] ?? pedido.statusnota,
      pendente: pedido.pendente === 'S',
      codtipoper: pedido.codtipoper,
      codemp: pedido.codemp,
      codvend: pedido.codvend,
    };
  }

  private formatItem(item: PedidoItem) {
    return {
      sequencia: Number(item.sequencia),
      codprod: Number(item.codprod),
      descrprod: item.descrprod,
      referencia: item.referencia?.trim() ?? null,
      quantidade: Number(item.qtdneg ?? 0),
      valor_unitario: Number(item.vlrunit ?? 0),
      valor_total: Number(item.vlrtot ?? 0),
      unidade: item.codvol?.trim() ?? null,
    };
  }
}

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Pedido,
  PedidoItem,
  SankhyaRepository,
} from '../sankhya/sankhya.repository';
import { SankhyaService } from '../sankhya/sankhya.service';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateOrderDto, CreateOrderItemDto } from './dto/create-order.dto';
import { SaveOrderItemDto } from './dto/order-item.dto';

/**
 * Valores que os 64 pedidos reais deste vendedor usam na TGFCAB. Não são
 * chute: saíram de `group by` sobre os pedidos já gravados com a TOP 1000.
 */
const TOP_ORCAMENTO = 1000;
const CODNAT = 6010101;
const CODCENCUS = 1302007;

/**
 * Marca o pedido como rascunho vindo do app offline.
 *
 * Precisa de marcador porque `STATUSNOTA = 'A'` não distingue nada: a TOP 1000
 * já tem 96.588 pedidos nesse estado, ~24 mil por ano. Sem a marca, rascunho
 * abandonado entra no funil de vendas e na meta do vendedor.
 *
 * `AD_OFFLINE` foi escolhido por ser um campo que já existe na TGFCAB e está
 * 100% vazio. O candidato óbvio, `APROVADO`, não serve: está 'N' em 801.357 dos
 * 801.358 pedidos da TOP 1000 — é o padrão de todos.
 */
const MARCA_RASCUNHO = 'AD_OFFLINE';

/**
 * `AD_ORIGEM` — campo da Social que separa venda ativa de passiva.
 *
 * Ativa = o vendedor procurou o cliente. Passiva = o cliente comprou sozinho,
 * que é o caso do B2B. Ambos cadastrados no TDDOPC.
 *
 * ⚠️ Na TOP 1000 há 799.700 pedidos com '1' e **nenhum** com '2'. O B2B será o
 * primeiro a gravar 'Passiva', então relatórios que hoje filtram AD_ORIGEM='1'
 * vão deixar de enxergar essas vendas.
 */
const ORIGEM = { vendedor: '1', empresa: '2' } as const;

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
    private readonly prisma: PrismaService,
  ) {}

  /**
   * Cria o pedido no ERP: cabeçalho e itens numa única chamada ao
   * CACSP.incluirNota, que é a forma documentada no Swagger da Sankhya
   * (http://swagger.sankhya.com.br/#/Pedidos/post_Pedidos).
   *
   * A chamada é única de propósito: o `INFORMARPRECO` mora em `nota.itens`, ao
   * lado de `item`. Mandando os itens à parte pelo incluirAlterarItemNota — como
   * era antes — não existe onde colocá-lo, e o ERP fica no comportamento padrão.
   *
   * Os impostos NÃO são enviados. A API antiga calculava ICMS/ST por conta e
   * mandava prontos; aqui o próprio CACSP calcula, que é a razão de usar o
   * serviço do ERP em vez de INSERT.
   *
   * Não confirma a nota: nasce em aberto e marcado como rascunho. Quem confirma
   * é o `confirmar()`, quando o vendedor decide enviar de verdade.
   */
  async create(dto: CreateOrderDto) {
    if (!dto.uuid) {
      const { nunota, avisos, bloqueado } = await this.gravar(dto);
      return {
        ...(await this.montarResposta(nunota, false)),
        avisos,
        bloqueado,
      };
    }

    const revisao = dto.revisao ?? 0;
    const anterior = await this.reservar(dto.uuid);

    // Já existe pedido para este uuid. Reenvio de rede devolve o que existe;
    // revisão maior significa que o vendedor editou o rascunho offline, e aí o
    // pedido é refeito — é a única via que deixa o ERP precificar (ver
    // alterarQuantidade para o porquê de não dar para editar item a item).
    if (anterior?.nunota) {
      if (revisao <= anterior.revisao) {
        return this.montarResposta(anterior.nunota, true);
      }

      await this.descartarRascunho(anterior.nunota);
    }

    try {
      const { nunota, avisos, bloqueado } = await this.gravar(dto);

      await this.prisma.order_submissions.update({
        where: { uuid: dto.uuid },
        data: { nunota, revisao, updated_at: new Date() },
      });

      return {
        ...(await this.montarResposta(nunota, false)),
        avisos,
        bloqueado,
      };
    } catch (erro) {
      // Solta a reserva: o pedido não existe, então o reenvio precisa poder
      // tentar de novo. Sem isso, um erro de cadastro (cliente sem conta de
      // cobrança, produto sem custo) travaria aquele uuid para sempre.
      await this.prisma.order_submissions
        .deleteMany({ where: { uuid: dto.uuid, nunota: null } })
        .catch(() => undefined);
      throw erro;
    }
  }

  /**
   * Apaga o rascunho anterior antes de refazer.
   *
   * Só apaga se ainda for rascunho: pedido já confirmado é documento, e some
   * silenciosamente seria pior que recusar. Falha aqui não interrompe o
   * reenvio — pior caso sobra um rascunho órfão, que é visível na lista.
   */
  private async descartarRascunho(nunota: number) {
    const pedido = await this.repo.findPedidoByNunota(nunota);

    if (pedido?.ad_offline !== 'S') return;

    await this.sankhya
      .invoke('DatasetSP.removeRecord', {
        entityName: 'CabecalhoNota',
        standAlone: false,
        pks: [{ NUNOTA: String(nunota) }],
      })
      .catch(() => undefined);
  }

  /** Grava cabeçalho + itens no ERP e devolve o NUNOTA. */
  private async gravar(dto: CreateOrderDto) {
    const top = await this.repo.findTopVigente(TOP_ORCAMENTO);

    if (!top) {
      throw new BadRequestException(
        `Tipo de operação ${TOP_ORCAMENTO} não está ativo no ERP.`,
      );
    }

    const itens: Record<string, { $: string }>[] = [];

    for (const item of this.agrupar(dto.itens)) {
      const dados = await this.repo.findDadosItem(item.codprod, dto.codemp);

      itens.push(
        this.campos({
          NUNOTA: '',
          CODPROD: item.codprod,
          QTDNEG: item.quantidade,
          CODLOCALORIG: item.codlocal ?? dados?.codlocal ?? undefined,
          CODVOL: dados?.codvol?.trim(),
          // 'False' deixa o desconto promocional vigente valer. Só faria
          // sentido 'True' se estivéssemos mandando preço — e não estamos.
          IGNOREDESCPROMOQTD: 'False',
        }),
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
        itens: {
          // Cru, não `{ $: valor }`: é atributo do bloco `itens`, não campo da
          // ItemNota. 'False' = o ERP resolve o preço pela tabela vigente do
          // cliente (TGFPAR.CODTAB -> TGFTAB -> NUTAB), em vez de aceitar o
          // nosso. Por isso VLRUNIT e PERCDESC não vão no item: com
          // INFORMARPRECO 'False' eles deixam de ser obrigatórios e mandá-los
          // só serviria para brigar com a tabela.
          INFORMARPRECO: 'False',
          item: itens,
        },
      },
    });

    const nunota = Number(cabecalho?.pk?.NUNOTA?.$ ?? cabecalho?.pk?.NUNOTA);

    if (!nunota) {
      throw new BadRequestException('O ERP não devolveu o número do pedido.');
    }

    // Frete e marca de rascunho vão juntos no mesmo saveRecord.
    //
    // O frete NÃO passa pelo CACSP. Medido: com o valor no cabecalho do
    // incluirNota (string com ponto, número, e também num update posterior) o
    // serviço responde status 1 e a TGFCAB fica com VLRFRETE = 0; com vírgula
    // ele recusa. O saveRecord grava de verdade — por isso vai separado, e
    // depois dos itens, para não perder o valor num recálculo da nota.
    const campos: Record<string, string | number> = {
      [MARCA_RASCUNHO]: 'S',
      AD_ORIGEM: ORIGEM[dto.origem ?? 'vendedor'],
    };
    if (dto.vlrfrete) campos.VLRFRETE = dto.vlrfrete;

    // Sem redespacho a confirmação cai em "EXIGIR INFORMAR TRANSPORTADORA".
    // O ERP escolhe a transportadora pelo cadastro do parceiro; o redespacho
    // recebe a mesma, como nos pedidos do app (3368890: 283 nos dois).
    const transporte = await this.repo.findTransporteByNunota(nunota);
    const naNota = Number(transporte?.codparctransp ?? 0);
    const transp = naNota > 0 ? naNota : await this.repo.findTranspSocial(dto.codparc);
    if (transp > 0 && !naNota) campos.CODPARCTRANSP = transp;
    if (transp > 0 && !Number(transporte?.redespacho ?? 0)) {
      campos.AD_CODPARCREDESPACHO = transp;
    }

    await this.sankhya.saveRecord('CabecalhoNota', campos, { NUNOTA: nunota });

    return {
      nunota,
      // O ERP grava o pedido e AVISA que ele ficou retido — não é erro, e por
      // isso passa despercebido. Sem devolver isso, o vendedor sai da tela
      // achando que vendeu, quando o pedido depende de liberação de crédito.
      avisos: this.avisos(cabecalho),
      bloqueado: !!cabecalho?.liberacoes,
    };
  }

  /**
   * Reserva o uuid antes de chamar o ERP e devolve o pedido quando o envio já
   * aconteceu.
   *
   * A reserva vem primeiro porque a criação leva ~10s: se gravássemos o vínculo
   * só no fim, dois reenvios simultâneos passariam os dois pela consulta e
   * criariam dois pedidos. Com a unique, o segundo bate no conflito.
   */
  private async reservar(uuid: string) {
    try {
      await this.prisma.order_submissions.create({ data: { uuid } });
      return null;
    } catch {
      const envio = await this.prisma.order_submissions.findUnique({
        where: { uuid },
      });

      if (envio?.nunota) return envio;

      // Reservado e ainda sem NUNOTA: o primeiro envio está em andamento.
      // 409 e não erro de validação — o app deve tentar de novo, não desistir.
      throw new ConflictException(
        'Este pedido já está sendo enviado. Aguarde e consulte antes de reenviar.',
      );
    }
  }

  /**
   * Soma as quantidades do mesmo produto.
   *
   * O gatilho TRG_COMPOUND_PRODREP_TGFITE recusa o pedido inteiro com "produto
   * repetido". Num rascunho editado ao longo de dias, o vendedor adicionar a
   * mesma peça duas vezes é questão de tempo — e ele só descobriria no envio.
   */
  private agrupar(itens: CreateOrderItemDto[]) {
    const porProduto = new Map<number, CreateOrderItemDto>();

    for (const item of itens) {
      const atual = porProduto.get(item.codprod);

      if (atual) {
        atual.quantidade += item.quantidade;
      } else {
        porProduto.set(item.codprod, { ...item });
      }
    }

    return [...porProduto.values()];
  }

  /**
   * `duplicado` diz ao app que este NUNOTA veio de um envio anterior com o
   * mesmo uuid — nada foi gravado agora. Sem isso o reenvio pareceria um pedido
   * novo e o vendedor acharia que vendeu duas vezes.
   */
  private async montarResposta(nunota: number, duplicado: boolean) {
    const pedido = await this.findByNunota(nunota);

    return { ...pedido, duplicado };
  }

  /**
   * Altera a quantidade de um item que já está no rascunho.
   *
   * Só quantidade, e só de item existente. **Incluir produto novo não passa por
   * aqui** — passa por um reenvio com revisão maior, que refaz o pedido pelo
   * `incluirNota`. O motivo é o preço:
   *
   * O `incluirAlterarItemNota` exige `VLRUNIT` e `VLRTOT` (medido: sem eles
   * recusa com "O campo 'Preço' deve ser informado.") e não tem
   * `INFORMARPRECO`, que só existe no bloco `itens` do incluirNota. Para um
   * item que já existe isso é inofensivo: reaproveitamos o preço que o próprio
   * ERP gravou. Para um produto novo, alguém teria que inventar o preço — e
   * quando tentei deduzir a tabela vigente cheguei a 130,4196 onde o ERP tinha
   * cobrado 126,507. Errado por fora é pior que não fazer.
   */
  async alterarQuantidade(nunota: number, dto: SaveOrderItemDto) {
    await this.exigirRascunho(nunota);

    const item = await this.repo.findItemNota(nunota, dto.sequencia);

    if (!item) {
      throw new NotFoundException(
        `Item ${dto.sequencia} não existe neste pedido.`,
      );
    }

    const preco = Number(item.vlrunit ?? 0);

    if (!preco) {
      throw new BadRequestException(
        'O item está sem preço no ERP. Reenvie o rascunho para recalcular.',
      );
    }

    await this.sankhya.invokeCom('CACSP.incluirAlterarItemNota', {
      nota: {
        // Cru, não `{ $: valor }`: embrulhado, o ERP responde
        // "É necessário informar o atributo 'NUNOTA'".
        NUNOTA: nunota,
        itens: {
          item: this.campos({
            NUNOTA: nunota,
            SEQUENCIA: dto.sequencia,
            CODPROD: Number(item.codprod),
            QTDNEG: dto.quantidade,
            VLRUNIT: preco,
            VLRTOT: Math.round(preco * dto.quantidade * 100) / 100,
            VLRDESC: 0,
            PERCDESC: 0,
          }),
        },
      },
    });

    return this.findByNunota(nunota);
  }

  /** Remove um item do rascunho. `CACSP.excluirItemNota` (`/ExcAltItemPedido`). */
  async removerItem(nunota: number, sequencia: number) {
    await this.exigirRascunho(nunota);

    const itens = await this.repo.findItensByNunota(nunota);

    if (!itens.some((i) => Number(i.sequencia) === sequencia)) {
      throw new NotFoundException(`Item ${sequencia} não existe neste pedido.`);
    }

    await this.sankhya.invokeCom('CACSP.excluirItemNota', {
      nota: {
        itens: {
          item: this.campos({ NUNOTA: nunota, SEQUENCIA: sequencia }),
        },
      },
    });

    return this.findByNunota(nunota);
  }

  /**
   * Descarta um rascunho a pedido do vendedor.
   *
   * Diferente do `descartarRascunho`, que é interno e engole erro: aqui o
   * vendedor mandou apagar e precisa saber se apagou. Pedido já enviado é
   * documento e o `exigirRascunho` recusa.
   */
  async descartar(nunota: number) {
    await this.exigirRascunho(nunota);

    await this.sankhya.invoke('DatasetSP.removeRecord', {
      entityName: 'CabecalhoNota',
      standAlone: false,
      pks: [{ NUNOTA: String(nunota) }],
    });

    // Solta o uuid: sem isso, um reenvio do mesmo rascunho cairia na reserva
    // e devolveria um pedido que não existe mais.
    await this.prisma.order_submissions
      .deleteMany({ where: { nunota } })
      .catch(() => undefined);

    return { nunota, excluido: true };
  }

  /**
   * Envia de verdade: confirma a nota e tira a marca de rascunho.
   *
   * O payload segue o que a API antiga já usava (SankhyaHttpService::confirmOrder);
   * `CACSP.confirmarNota` não está no Swagger público.
   */
  async confirmar(nunota: number) {
    await this.exigirRascunho(nunota);

    const itens = await this.repo.findItensByNunota(nunota);

    // Confirmar pedido vazio gera nota de valor zero — e o cabeçalho fica lá.
    if (itens.length === 0) {
      throw new BadRequestException(
        'O pedido não tem itens. Inclua ao menos um antes de enviar.',
      );
    }

    await this.sankhya.invokeCom('CACSP.confirmarNota', {
      nota: {
        NUNOTA: { $: String(nunota) },
        confirmacaoCentralNota: 'true',
        ehPedidoWeb: 'false',
        atualizaPrecoItemPedCompra: 'false',
        txProperties: {
          prop: [{ name: 'br.com.utiliza.dtneg.servidor', value: 'false' }],
        },
      },
    });

    // Só depois de confirmado: se a confirmação falhar, o pedido continua
    // rascunho e o vendedor consegue voltar nele.
    await this.sankhya.saveRecord(
      'CabecalhoNota',
      { [MARCA_RASCUNHO]: '' },
      { NUNOTA: nunota },
    );

    return this.findByNunota(nunota);
  }

  /**
   * Carrega o pedido e recusa se ele não for mais rascunho.
   *
   * Sem essa trava dá para alterar item de pedido já confirmado — que é o que o
   * gatilho de alteração pós-faturamento existe para impedir, com mensagem bem
   * menos clara.
   */
  private async exigirRascunho(nunota: number) {
    const pedido = await this.repo.findPedidoByNunota(nunota);

    if (!pedido) throw new NotFoundException('Pedido não encontrado');

    if (pedido.ad_offline !== 'S') {
      throw new BadRequestException(
        'Este pedido já foi enviado e não pode mais ser alterado.',
      );
    }

    return pedido;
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

  async findBySeller(codvend: number, limit?: number) {
    const pedidos = await this.repo.findPedidosBySeller(codvend, limit);
    return pedidos.map((p) => this.format(p));
  }

  async findByCustomer(codparc: number, limit?: number) {
    const pedidos = await this.repo.findPedidosByCustomer(codparc, limit);
    return pedidos.map((p) => this.format(p));
  }

  /** Rascunhos que já subiram — é o que traz os pedidos de volta após reinstalar. */
  async findRascunhos(
    filtro: { codvend?: number; codparc?: number },
    limit?: number,
  ) {
    const pedidos = await this.repo.findRascunhos(filtro, limit);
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
      // O app usa isso para saber se ainda dá para editar e para separar a
      // lista de "rascunhos" da de "enviados".
      rascunho: pedido.ad_offline === 'S',
      // Nulo no detalhe, onde `itens` já vem inteiro; preenchido na listagem.
      qtd_itens:
        pedido.qtd_itens === undefined || pedido.qtd_itens === null
          ? null
          : Number(pedido.qtd_itens),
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

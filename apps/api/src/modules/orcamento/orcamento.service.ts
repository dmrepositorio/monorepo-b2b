import { CODPARC_A_COMBINAR, CODPARC_RETIRADA } from '../carrier/opcoes-especiais';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ClientesErpService } from '../erp-gateway/clientes-erp.service';
import { ClientesEntregaService } from '../erp-gateway/clientes-entrega.service';
import { ComercialErpService } from '../erp-gateway/comercial-erp.service';
import { NegociacaoAtiva, NegotiationService } from '../negotiation/negotiation.service';
import { chavePreco, PedidoErpService } from '../order/pedido-erp.service';
import { ProductImageService } from '../product-image/product-image.service';
import { unidadesPorProduto } from '../product/unidades';
import { CreateOrcamentoDto, ListOrcamentosDto } from './dto/create-orcamento.dto';
import { gerarPdfOrcamento } from './orcamento-pdf.builder';
import type { OrcamentoDados, OrcamentoItemSnapshot } from './orcamento.types';
import type { Sessao } from '../../common/auth/session.decorator';
import { AcessoService } from '../../common/auth/acesso.service';

const TIPO_FRETE_LABEL: Record<string, string> = {
  C: 'CIF - Contratação',
  F: 'FOB - Por conta do destinatário',
  S: 'Sem frete',
  R: 'Retira na Social',
  D: 'Retirar no local',
  A: 'Frete a combinar',
};

@Injectable()
export class OrcamentoService {
  private readonly logger = new Logger(OrcamentoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clientes: ClientesErpService,
    private readonly entrega: ClientesEntregaService,
    private readonly erp: ComercialErpService,
    private readonly pedidoErp: PedidoErpService,
    private readonly negociacoesErp: NegotiationService,
    private readonly images: ProductImageService,
    private readonly acesso: AcessoService,
  ) {}

  /**
   * Salva o orçamento inteiro no Postgres (snapshot completo de cliente,
   * vendedor, entrega, pagamento, totais e itens) enriquecido com os dados do
   * ERP e as miniaturas de produto.
   */
  async criar(dto: CreateOrcamentoDto, usuario: Sessao): Promise<OrcamentoDados> {
    if (dto.itens.some((item) => item.preco_ajustado != null)) {
      this.acesso.exigirPodeAjustarPreco(usuario);
    }

    const codvend = usuario.codvendSessao ?? 0;
    const codparc = await this.acesso.cliente(usuario, dto.codparc);
    const codprods = [...new Set(dto.itens.map((i) => i.codprod))];

    // Só negociação que o grupo de autorização do cliente permite (CORE_E01861 no ERP).
    if (dto.codtipvenda) {
      await this.negociacoesErp.exigirAutorizada(codparc, dto.codtipvenda);
    }

    // Consulta em paralelo tudo que enriquece o cabeçalho e os itens.
    const [
      cliente,
      perfil,
      vendedor,
      negociacoes,
      enderecosContato,
      unidadesRows,
      produtos,
      capas,
    ] = await Promise.all([
      this.clienteOrcamento(codparc).catch((err: any) => {
        this.logger.warn(
          `Falha ao consultar cliente ${codparc} para orçamento: ${err?.message ?? err}`,
        );
        return null;
      }),
      this.erp.perfilParceiro(codparc).catch(() => null),
      codvend
        ? this.erp.vendedor(codvend).catch((err: any) => {
            this.logger.warn(
              `Falha ao consultar vendedor ${codvend} para orçamento: ${err?.message ?? err}`,
            );
            return null;
          })
        : null,
      dto.codtipvenda
        ? this.negociacoesErp
            .findAtivasPorCodigo()
            .catch(() => new Map<number, NegociacaoAtiva>())
        : Promise.resolve(new Map<number, NegociacaoAtiva>()),
      dto.codcontato_entrega
        ? this.entrega.enderecos(codparc, dto.codcontato_entrega).catch(() => [])
        : Promise.resolve([]),
      this.pedidoErp.unidades(codprods).catch(() => []),
      this.erp.produtosOrcamento(codprods).catch(() => []),
      this.images.capas(codprods).catch(() => new Map<number, string>()),
    ]);

    const prodPorCod = new Map(produtos.map((p) => [Number(p.codprod), p]));
    const unidadesMap = unidadesPorProduto(unidadesRows, () => null);

    // Negociação (prazo de venda). O preço já vem do ERP para a negociação.
    const negociacao = dto.codtipvenda ? negociacoes.get(dto.codtipvenda) ?? null : null;

    // Unidade de cada item: a pedida, se o produto vende nela; senão a padrão.
    const unidadeDe = (entrada: { codprod: number; codvol?: string | null }) => {
      const p = prodPorCod.get(entrada.codprod);
      const listaUn = unidadesMap.get(entrada.codprod) ?? [];
      const padraoUn = listaUn.find((u) => u.padrao);
      const pedida = entrada.codvol?.trim().toUpperCase();
      const un = pedida ? listaUn.find((u) => u.codvol === pedida) : padraoUn;
      return un?.codvol || pedida || p?.codvol?.trim() || 'PC';
    };

    // Preço do ERP para o cliente, por produto e unidade (`/v1/precos/contextualizado`).
    const precos = await this.precosOrcamento({
      codemp: dto.codemp,
      codparc,
      codvend: codvend || cliente?.codvend || 0,
      codtipvenda: dto.codtipvenda ?? null,
      itens: dto.itens.map((i) => ({
        codprod: i.codprod,
        codvol: unidadeDe(i),
        quantidade: i.quantidade,
      })),
    });

    // Endereço e cidade de entrega
    const contatoEntrega = enderecosContato[0] ?? null;
    const cidadeEntrega = contatoEntrega?.cidade
      ? [contatoEntrega.cidade, contatoEntrega.uf].filter(Boolean).join(' - ')
      : cliente?.cidade
        ? [cliente.cidade, cliente.uf].filter(Boolean).join(' - ')
        : null;

    // Transportadora escolhida (a padrão do cliente era campo AD_* da Social).
    const codparctransp = dto.codparctransp ?? null;
    const transportadora =
      dto.codparctransp === CODPARC_RETIRADA
        ? 'Retirar no local'
        : dto.codparctransp === CODPARC_A_COMBINAR
          ? 'Frete a combinar'
          : dto.codparctransp
            ? await this.erp.nomeParceiro(dto.codparctransp).catch(() => null)
            : null;

    // Monta cada item calculando preço original, desconto e preço líquido
    const itens: OrcamentoItemSnapshot[] = [];
    let totalPecas = 0;
    let valorProdutos = 0;
    let valorDesconto = 0;
    let valorComDesconto = 0;

    dto.itens.forEach((entrada, idx) => {
      const p = prodPorCod.get(entrada.codprod);
      const unidade = unidadeDe(entrada);

      // Preço do ERP na unidade escolhida, já com a negociação (o REST
      // devolve na unidade pedida). Promoção da Social (FC_GET_VLR_PROMO_SOCIAL)
      // não existe no ERP padrão.
      const precoErp = precos.get(chavePreco(entrada.codprod, unidade));
      const precoTabelaUn = precoErp != null && precoErp > 0 ? arred2(precoErp) : null;
      const precoPromoUn: number | null = null;

      if (
        !usuario.podeAjustarPreco &&
        (precoTabelaUn == null || !(precoTabelaUn > 0))
      ) {
        throw new BadRequestException(
          `Produto ${entrada.codprod} sem preço disponível para este cliente.`,
        );
      }

      // Valor de referência (antes do desconto) e valor líquido (com desconto)
      let vlrOriginal =
        precoTabelaUn ??
        (usuario.podeAjustarPreco && entrada.valor_unitario != null
          ? arred2(entrada.valor_unitario)
          : 0);
      let vlrLiquido =
        precoPromoUn != null && precoPromoUn < vlrOriginal
          ? precoPromoUn
          : vlrOriginal;

      if (entrada.preco_ajustado != null && entrada.preco_ajustado > 0) {
        const ajustado = arred2(entrada.preco_ajustado);
        if (ajustado >= vlrOriginal) {
          vlrOriginal = ajustado;
          vlrLiquido = ajustado;
        } else {
          vlrLiquido = ajustado;
        }
      }

      const vlrDescUnit = arred2(Math.max(0, vlrOriginal - vlrLiquido));
      const vlrTotalItem = arred2(vlrLiquido * entrada.quantidade);

      totalPecas += entrada.quantidade;
      valorProdutos += arred2(vlrOriginal * entrada.quantidade);
      valorDesconto += arred2(vlrDescUnit * entrada.quantidade);
      valorComDesconto += vlrTotalItem;

      const descr = (p?.descrprod || `PRODUTO ${entrada.codprod}`).trim();
      const compl = p?.compldesc?.trim() || null;
      const complIgual =
        compl && compl.toUpperCase() === descr.toUpperCase() ? null : compl;

      itens.push({
        seq: idx + 1,
        codprod: entrada.codprod,
        marca: p?.marca?.trim() || null,
        codigo_catalogo: p?.referencia?.trim() || null,
        descricao_resumida: descr,
        descricao_complementar: complIgual,
        unidade,
        quantidade: entrada.quantidade,
        valor_unitario: vlrOriginal,
        valor_desconto: vlrDescUnit,
        valor_com_desconto: vlrLiquido,
        valor_total: vlrTotalItem,
        imagem_url: capas.get(entrada.codprod) ?? null,
      });
    });

    valorProdutos = arred2(valorProdutos);
    valorDesconto = arred2(valorDesconto);
    valorComDesconto = arred2(valorComDesconto);

    // Frete só entra no total quando o cliente paga (FOB); CIF a Social paga.
    const ciffob = dto.ciffob ?? null;
    const valorFrete =
      ciffob === 'F' ? arred2(Number(dto.vlrfrete ?? 0)) : 0;
    const tipoFrete = ciffob ? (TIPO_FRETE_LABEL[ciffob] ?? ciffob) : null;
    const despesasAcessorias = 0;
    const valorIcmsSt = 0;
    const valorTotal = arred2(
      valorComDesconto + valorFrete + despesasAcessorias + valorIcmsSt,
    );

    const enderecoCliente = formatarEnderecoCliente(cliente);

    const criado = await this.prisma.orcamentos.create({
      data: {
        user_id: usuario.id,
        codvend,
        vendedor_nome:
          vendedor?.nome?.trim() || usuario.nome?.trim() || `Vendedor ${codvend}`,
        vendedor_email: vendedor?.email?.trim() || usuario.email?.trim() || null,
        codemp: dto.codemp,
        codparc,
        cliente_razao_social: cliente?.razaosocial?.trim() || cliente?.nomeparc?.trim() || null,
        cliente_nome: cliente?.nomeparc?.trim() || cliente?.razaosocial?.trim() || null,
        cliente_cnpj: cliente?.cgc_cpf?.trim() || null,
        cliente_ie: cliente?.identinscestad?.trim() || null,
        cliente_email: resolverEmailCliente(cliente?.email, cliente?.emailnfe),
        cliente_perfil: perfil,
        cliente_endereco: enderecoCliente,
        codtipvenda: dto.codtipvenda ?? null,
        prazo_venda: negociacao?.descricao?.trim() || null,
        codcontato_entrega: dto.codcontato_entrega ?? null,
        cidade_entrega: cidadeEntrega,
        codparctransp,
        transportadora,
        tipo_frete: tipoFrete,
        observacao: dto.observacao?.trim() || null,
        total_itens: itens.length,
        total_pecas: totalPecas,
        valor_produtos: valorProdutos,
        valor_desconto: valorDesconto,
        valor_com_desconto: valorComDesconto,
        valor_frete: valorFrete,
        despesas_acessorias: despesasAcessorias,
        valor_icms_st: valorIcmsSt,
        valor_total: valorTotal,
        itens: itens as unknown as Prisma.InputJsonValue,
      },
    });

    return this.formatar(criado);
  }

  /** Lista os orçamentos salvos do vendedor (ou do cliente/backoffice). */
  async listar(query: ListOrcamentosDto, usuario: Sessao) {
    const limit = query.limit ?? 50;
    const pagina = query.pagina ?? 1;
    const skip = (pagina - 1) * limit;

    const where: Prisma.orcamentosWhereInput = {};

    if (!this.acesso.backOffice(usuario)) {
      if (usuario.codparc) {
        where.codparc = usuario.codparc;
      } else {
        where.codvend = this.acesso.vendedor(usuario);
      }
    }

    if (query.customer_id) {
      where.codparc = await this.acesso.cliente(usuario, query.customer_id);
    }

    const busca = query.busca?.trim();
    if (busca) {
      const numero = /^\d+$/.test(busca) ? BigInt(busca) : null;
      const digits = busca.replace(/\D/g, '');
      where.OR = [
        ...(numero ? [{ id: numero }] : []),
        ...(numero && Number(busca) <= 2147483647
          ? [{ codparc: Number(busca) }]
          : []),
        { cliente_nome: { contains: busca, mode: 'insensitive' } },
        { cliente_razao_social: { contains: busca, mode: 'insensitive' } },
        ...(digits.length >= 4
          ? [{ cliente_cnpj: { contains: digits } }]
          : []),
      ];
    }

    const linhas = await this.prisma.orcamentos.findMany({
      where,
      orderBy: { created_at: 'desc' },
      take: limit,
      skip,
      select: {
        id: true,
        codvend: true,
        vendedor_nome: true,
        codemp: true,
        codparc: true,
        cliente_razao_social: true,
        cliente_nome: true,
        cliente_cnpj: true,
        prazo_venda: true,
        total_itens: true,
        total_pecas: true,
        valor_total: true,
        created_at: true,
      },
    });

    return linhas.map((r) => ({
      id: Number(r.id),
      codvend: r.codvend,
      vendedor_nome: r.vendedor_nome,
      codemp: r.codemp,
      codparc: r.codparc,
      cliente_razao_social: r.cliente_razao_social,
      cliente_nome: r.cliente_nome,
      cliente_cnpj: r.cliente_cnpj,
      prazo_venda: r.prazo_venda,
      total_itens: r.total_itens,
      total_pecas: Number(r.total_pecas),
      valor_total: Number(r.valor_total),
      created_at: r.created_at.toISOString(),
    }));
  }

  /** Detalhe completo de um orçamento salvo (com todos os itens). */
  async consultar(id: number, usuario: Sessao): Promise<OrcamentoDados> {
    const registro = await this.buscarComAcesso(id, usuario);
    const dados = this.formatar(registro);

    // Fallback de leitura para orçamentos gravados antes da correção da
    // consulta do cliente (sem alterar dados no banco).
    if (!dados.cliente_razao_social && !dados.cliente_nome && dados.codparc > 0) {
      const cliente = await this.clienteOrcamento(dados.codparc).catch(() => null);
      if (cliente) {
        dados.cliente_razao_social =
          cliente.razaosocial?.trim() || cliente.nomeparc?.trim() || null;
        dados.cliente_nome =
          cliente.nomeparc?.trim() || cliente.razaosocial?.trim() || null;
        dados.cliente_cnpj = dados.cliente_cnpj || cliente.cgc_cpf?.trim() || null;
        dados.cliente_ie = dados.cliente_ie || cliente.identinscestad?.trim() || null;
        dados.cliente_email =
          dados.cliente_email ||
          resolverEmailCliente(cliente.email, cliente.emailnfe);
        dados.cliente_endereco =
          dados.cliente_endereco || formatarEnderecoCliente(cliente);
        if (!dados.cidade_entrega && cliente.cidade) {
          dados.cidade_entrega = [cliente.cidade, cliente.uf]
            .filter(Boolean)
            .join(' - ');
        }
      }
    }

    return dados;
  }

  /** Gera o PDF do orçamento salvo para download/compartilhamento. */
  async pdf(id: number, usuario: Sessao): Promise<{ buffer: Buffer; nome: string }> {
    const dados = await this.consultar(id, usuario);
    const buffer = await gerarPdfOrcamento(dados);
    return {
      buffer,
      nome: `orcamento-${dados.id}.pdf`,
    };
  }

  /** Remove um orçamento salvo do vendedor. */
  async excluir(id: number, usuario: Sessao) {
    await this.buscarComAcesso(id, usuario);
    await this.prisma.orcamentos.delete({ where: { id: BigInt(id) } });
    return { excluido: true, id };
  }

  /** Cliente do cabeçalho (Parceiro pelo loadRecords, com o endereço por extenso). */
  private async clienteOrcamento(codparc: number) {
    const c = await this.clientes.porCodigo(codparc);
    if (!c) return null;
    return {
      codparc: c.codparc,
      codvend: c.codvend,
      razaosocial: c.razaosocial,
      nomeparc: c.nomeparc,
      cgc_cpf: c.cgc_cpf,
      identinscestad: c.identinscestad,
      email: c.email,
      emailnfe: c.emailnfe ?? null,
      tipo_logradouro: c.tipo_logradouro ?? null,
      logradouro: c.logradouro,
      numend: c.numend != null ? String(c.numend) : null,
      complemento: c.complemento,
      bairro: c.bairro,
      cidade: c.cidade,
      uf: c.uf,
      cep: c.cep,
    };
  }

  /**
   * Preços do ERP para os itens; sem a negociação, a da nota modelo. Falha
   * do ERP vira mapa vazio: o item sem preço é recusado adiante (ou fica com
   * o valor informado, para quem pode ajustar preço).
   */
  private async precosOrcamento(p: {
    codemp: number;
    codparc: number;
    codvend: number;
    codtipvenda: number | null;
    itens: { codprod: number; codvol: string; quantidade: number }[];
  }): Promise<Map<string, number>> {
    try {
      const codtipvenda =
        p.codtipvenda || (await this.pedidoErp.notaModelo()).codtipvenda || 0;
      return await this.pedidoErp.precos(
        { codemp: p.codemp, codparc: p.codparc, codvend: p.codvend, codtipvenda },
        p.itens,
      );
    } catch (err: any) {
      this.logger.warn(
        `Falha ao consultar preços do cliente ${p.codparc} para orçamento: ${err?.message ?? err}`,
      );
      return new Map();
    }
  }

  private async buscarComAcesso(id: number, usuario: Sessao) {
    const registro = await this.prisma.orcamentos.findUnique({
      where: { id: BigInt(id) },
    });
    if (!registro) {
      throw new NotFoundException('Orçamento não encontrado.');
    }

    if (!this.acesso.backOffice(usuario)) {
      const dono = usuario.codparc
        ? registro.codparc === usuario.codparc
        : usuario.codvendSessao != null &&
          registro.codvend === usuario.codvendSessao;
      if (!dono) {
        throw new ForbiddenException('Este orçamento não é seu.');
      }
    }

    return registro;
  }

  private formatar(r: {
    id: bigint;
    codvend: number;
    vendedor_nome: string | null;
    vendedor_email: string | null;
    codemp: number;
    codparc: number;
    cliente_razao_social: string | null;
    cliente_nome: string | null;
    cliente_cnpj: string | null;
    cliente_ie: string | null;
    cliente_email: string | null;
    cliente_perfil: string | null;
    cliente_endereco: string | null;
    codtipvenda: number | null;
    prazo_venda: string | null;
    codcontato_entrega: number | null;
    cidade_entrega: string | null;
    codparctransp: number | null;
    transportadora: string | null;
    tipo_frete: string | null;
    observacao: string | null;
    total_itens: number;
    total_pecas: Prisma.Decimal | number;
    valor_produtos: Prisma.Decimal | number;
    valor_desconto: Prisma.Decimal | number;
    valor_com_desconto: Prisma.Decimal | number;
    valor_frete: Prisma.Decimal | number;
    despesas_acessorias: Prisma.Decimal | number;
    valor_icms_st: Prisma.Decimal | number;
    valor_total: Prisma.Decimal | number;
    itens: Prisma.JsonValue;
    created_at: Date;
  }): OrcamentoDados {
    return {
      id: Number(r.id),
      codvend: r.codvend,
      vendedor_nome: r.vendedor_nome,
      vendedor_email: r.vendedor_email,
      codemp: r.codemp,
      codparc: r.codparc,
      cliente_razao_social: r.cliente_razao_social,
      cliente_nome: r.cliente_nome,
      cliente_cnpj: r.cliente_cnpj,
      cliente_ie: r.cliente_ie,
      cliente_email: r.cliente_email,
      cliente_perfil: r.cliente_perfil,
      cliente_endereco: r.cliente_endereco,
      codtipvenda: r.codtipvenda,
      prazo_venda: r.prazo_venda,
      codcontato_entrega: r.codcontato_entrega,
      cidade_entrega: r.cidade_entrega,
      codparctransp: r.codparctransp,
      transportadora: r.transportadora,
      tipo_frete: r.tipo_frete,
      observacao: r.observacao,
      total_itens: r.total_itens,
      total_pecas: Number(r.total_pecas),
      valor_produtos: Number(r.valor_produtos),
      valor_desconto: Number(r.valor_desconto),
      valor_com_desconto: Number(r.valor_com_desconto),
      valor_frete: Number(r.valor_frete),
      despesas_acessorias: Number(r.despesas_acessorias),
      valor_icms_st: Number(r.valor_icms_st),
      valor_total: Number(r.valor_total),
      itens: Array.isArray(r.itens)
        ? (r.itens as unknown as OrcamentoItemSnapshot[])
        : [],
      created_at: r.created_at.toISOString(),
    };
  }
}

function arred2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function resolverEmailCliente(
  email?: string | null,
  emailnfe?: string | null,
): string | null {
  const direto = email?.trim();
  if (direto) return direto;
  if (!emailnfe) return null;
  const candidatos = emailnfe
    .split(/[;,]/)
    .map((e) => e.trim())
    .filter((e) => e.includes('@') && !/@socialdistribuidora\.com\.br$/i.test(e));
  return candidatos[0] ?? null;
}

function formatarCep(cep?: string | null): string | null {
  if (!cep) return null;
  const d = cep.replace(/\D/g, '');
  if (d.length === 8) return `${d.slice(0, 2)}.${d.slice(2, 5)}-${d.slice(5)}`;
  return cep.trim();
}

function formatarEnderecoCliente(
  c: {
    tipo_logradouro: string | null;
    logradouro: string | null;
    numend: string | null;
    complemento: string | null;
    bairro: string | null;
    cidade: string | null;
    uf: string | null;
    cep: string | null;
  } | null,
): string | null {
  if (!c) return null;
  const rua = [c.tipo_logradouro?.trim(), c.logradouro?.trim()]
    .filter(Boolean)
    .join(' ');
  const partes: string[] = [];
  if (rua) {
    partes.push(c.numend?.trim() ? `${rua}, Nº ${c.numend.trim()}` : rua);
  }
  if (c.complemento?.trim()) partes.push(c.complemento.trim());
  if (c.bairro?.trim()) partes.push(`Bairro: ${c.bairro.trim()}`);
  if (c.cidade?.trim()) {
    partes.push(
      `Cidade: ${c.cidade.trim()}${c.uf?.trim() ? ` - ${c.uf.trim()}` : ''}`,
    );
  }
  const cepFmt = formatarCep(c.cep);
  if (cepFmt) partes.push(`CEP: ${cepFmt}`);
  return partes.length ? partes.join(', ') : null;
}

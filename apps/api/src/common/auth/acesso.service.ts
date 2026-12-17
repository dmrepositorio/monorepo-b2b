import { BadRequestException, ForbiddenException, Injectable, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { SankhyaService, sqlInt } from '../../modules/sankhya/sankhya.service';
import {
  daCarteira,
  ParceiroEndereco,
  sqlEnderecoParceiro,
} from '../../modules/sankhya/sankhya.repository';
import { isCnpj, onlyDigits } from '../utils/documento.util';
import type { OrigemPedido, Sessao } from './session.decorator';
import { empresaPadraoErp } from '../../modules/erp/erp-config.store';
import { ClientesErpService } from '../../modules/erp-gateway/clientes-erp.service';

/**
 * Autorização por objeto: este pedido, este cliente, este vendedor são de
 * quem está logado?
 *
 * No ERP tudo entra como o usuário técnico, então o Sankhya não barra nada —
 * a conferência é toda aqui, antes de qualquer chamada que altere ou devolva
 * dado de outra pessoa.
 *
 *  - vendedor: o vendedor é o fixado no login; clientes são os da carteira
 *    (TGFPAR.CODVEND) e pedidos os dele (TGFCAB.CODVEND);
 *  - empresa: só o próprio CODPARC;
 *  - admin/gestor: back office, enxergam tudo (não fazem pedido).
 *
 * Código de vendedor ou cliente vindo do front só vale para o back office;
 * para vendedor fora do próprio escopo responde 403; para empresa vale sempre
 * o valor da sessão.
 */
@Injectable()
export class AcessoService {
  constructor(
    private readonly sankhya: SankhyaService,
    @Optional() private readonly prisma?: PrismaService,
    @Optional() private readonly clientesErp?: ClientesErpService,
  ) {}

  /** Admin e gestor trabalham pelo painel e enxergam todos. */
  backOffice(usuario: Sessao) {
    return usuario.perfil === 'admin' || usuario.perfil === 'gestor';
  }

  /**
   * A empresa (CODEMP) que a operação deve usar.
   *
   *  - admin/gestor (back office): aceita a filial válida informada ou usa a
   *    empresa da sessão / padrão quando omitida;
   *  - vendedor e empresa: restritos à única empresa vinculada à sessão (ou
   *    `EMPRESA_PADRAO_CODEMP` quando a sessão não definir uma). Omitido usa a
   *    da sessão; diferente lança 403 com mensagem neutra.
   */
  empresa(usuario: Sessao, enviado?: number | null): number {
    const padrao =
      usuario.codemp && usuario.codemp > 0 ? usuario.codemp : empresaPadrao();

    if (enviado == null) return padrao;
    if (this.backOffice(usuario)) return enviado;
    if (enviado === padrao) return padrao;

    throw new ForbiddenException('Empresa não autorizada para esta sessão.');
  }

  /**
   * O vendedor que a operação deve usar. Empresa não consulta dado de
   * vendedor (meta, agenda, check-in); vendedor só opera com o próprio código
   * (outro `seller_id` retorna 403).
   */
  vendedor(usuario: Sessao, enviado?: number | null): number {
    if (this.backOffice(usuario)) {
      if (!enviado) throw new ForbiddenException('Informe o vendedor.');
      return enviado;
    }
    if (usuario.perfil !== 'vendedor' || !usuario.codvendSessao) {
      throw new ForbiddenException('Seu acesso não inclui dados de vendedor.');
    }
    if (enviado != null && Number(enviado) !== usuario.codvendSessao) {
      throw new ForbiddenException('Você não tem acesso a dados de outro vendedor.');
    }
    return usuario.codvendSessao;
  }

  /**
   * Vendedor usado para ordenar as negociações mais frequentes em
   * `GET /negotiations`:
   *  - back office: pode consultar qualquer `seller_id` (ou nenhum);
   *  - empresa: ignora `seller_id` da query e usa sempre o vendedor de
   *    atendimento fixado na sessão;
   *  - vendedor: exige que `seller_id`, quando enviado, seja o próprio
   *    (outro vendedor retorna 403).
   */
  vendedorParaNegociacoes(
    usuario: Sessao,
    enviado?: number | null,
  ): number | undefined {
    if (this.backOffice(usuario)) {
      return enviado ?? undefined;
    }
    if (usuario.perfil === 'empresa') {
      return usuario.codvendSessao ?? undefined;
    }
    return this.vendedor(usuario, enviado);
  }

  /** Origem do pedido derivada do papel da sessão — nunca do corpo da requisição. */
  origemPedido(usuario: Sessao): OrigemPedido {
    if (!usuario.origemPedido) {
      throw new ForbiddenException('Seu perfil não pode criar pedidos.');
    }
    return usuario.origemPedido;
  }

  /** 403 se a sessão não puder ajustar preço unitário (somente vendedor). */
  exigirPodeAjustarPreco(usuario: Sessao): void {
    if (!usuario.podeAjustarPreco) {
      throw new ForbiddenException('Só o vendedor pode ajustar o preço.');
    }
  }

  /**
   * Vendedor que entra em `TGFCAB.CODVEND` no pedido:
   *  - empresa: sempre o vendedor de atendimento da sessão (ignora `codvend` do corpo);
   *  - vendedor: sempre o próprio `codvendSessao` (403 se o corpo tentar outro vendedor);
   *  - back office com vínculo de vendedor: o próprio `codvendSessao`.
   */
  vendedorDoPedido(usuario: Sessao, enviado?: number | null): number {
    if (!usuario.origemPedido) {
      throw new ForbiddenException('Seu perfil não pode criar pedidos.');
    }
    if (!usuario.codvendSessao) {
      throw new BadRequestException(
        'Sua conta não tem vendedor vinculado para fazer pedidos.',
      );
    }
    if (
      usuario.perfil === 'vendedor' &&
      enviado != null &&
      Number(enviado) !== usuario.codvendSessao
    ) {
      throw new ForbiddenException('Você não tem acesso a dados de outro vendedor.');
    }
    return usuario.codvendSessao;
  }

  /**
   * O cliente que a operação deve usar: a empresa é sempre ela mesma; o
   * vendedor só usa cliente da carteira.
   */
  async cliente(usuario: Sessao, enviado?: number | null): Promise<number> {
    if (usuario.perfil === 'empresa') {
      if (!usuario.codparc) {
        throw new ForbiddenException('Sua conta não tem cliente vinculado.');
      }
      return usuario.codparc;
    }
    if (!enviado) throw new ForbiddenException('Informe o cliente.');
    await this.exigirCliente(usuario, enviado);
    return enviado;
  }

  /**
   * Como `cliente`, para onde o cliente é opcional (catálogo sem cliente usa
   * a tabela base).
   */
  async clienteOpcional(
    usuario: Sessao,
    enviado?: number | null,
  ): Promise<number | undefined> {
    if (usuario.perfil === 'empresa') {
      if (!usuario.codparc) {
        throw new ForbiddenException('Sua conta não tem cliente vinculado.');
      }
      return usuario.codparc;
    }
    if (!enviado) return undefined;
    await this.exigirCliente(usuario, enviado);
    return enviado;
  }

  /** 403 se o cliente não é da carteira do vendedor (ou não é a empresa). */
  async exigirCliente(usuario: Sessao, codparc: number): Promise<void> {
    if (this.backOffice(usuario)) return;

    if (usuario.perfil === 'empresa') {
      if (usuario.codparc && usuario.codparc === Number(codparc)) return;
      throw new ForbiddenException('Este cliente não é a sua conta.');
    }

    if (usuario.perfil !== 'vendedor') {
      throw new ForbiddenException('Seu acesso não permite consultar este cliente.');
    }

    // Cliente inexistente responde igual a cliente de outro vendedor: não
    // dizer o que existe na base de quem não tem acesso.
    const meu = usuario.codvendSessao;
    // Com a API Gateway configurada, a carteira é lida por ela (loadRecords).
    const gw = meu && this.clientesErp?.emUso() ? this.clientesErp : null;
    if (gw) {
      if (await gw.daCarteira(Number(codparc), meu!)) return;
      throw new ForbiddenException('Este cliente não está na sua carteira.');
    }
    const parceiro = meu
      ? await this.sankhya.queryFirst<{ codparc: number }>(
          `select p.codparc from tgfpar p
            where p.codparc = ${sqlInt(codparc)} and ${daCarteira('p', meu)}`,
        )
      : null;
    if (!parceiro) {
      throw new ForbiddenException('Este cliente não está na sua carteira.');
    }
  }

  /**
   * Mesmo gate de `exigirCliente`, mas quando consulta o ERP para vendedor já
   * traz o endereço atual do parceiro (`ParceiroEndereco`), evitando uma
   * segunda ida à `TGFPAR` na mesma requisição (ex.: `POST /api/checkins`).
   *
   * Para back office (admin/gestor) ou empresa, não consulta o ERP e devolve
   * `undefined`, deixando o chamador ler o endereço quando precisar.
   */
  async exigirClienteComEndereco(
    usuario: Sessao,
    codparc: number,
  ): Promise<ParceiroEndereco | undefined> {
    if (this.backOffice(usuario)) return undefined;

    if (usuario.perfil === 'empresa') {
      if (usuario.codparc && usuario.codparc === Number(codparc)) return undefined;
      throw new ForbiddenException('Este cliente não é a sua conta.');
    }

    if (usuario.perfil !== 'vendedor') {
      throw new ForbiddenException('Seu acesso não permite consultar este cliente.');
    }

    // Cliente inexistente responde igual a cliente de outro vendedor: não
    // dizer o que existe na base de quem não tem acesso.
    const meu = usuario.codvendSessao;
    // Com a API Gateway, a posse e o endereço saem da mesma leitura.
    const gw = meu && this.clientesErp?.emUso() ? this.clientesErp : null;
    const parceiro = !meu
      ? null
      : gw
        ? await gw.endereco(Number(codparc), meu)
        : await this.sankhya.queryFirst<ParceiroEndereco>(
            sqlEnderecoParceiro(codparc, daCarteira('p', meu)),
          );
    if (!parceiro) {
      throw new ForbiddenException('Este cliente não está na sua carteira.');
    }
    return parceiro;
  }

  /**
   * 403 se o pedido não é do usuário: da empresa quando o CODPARC é o dela;
   * do vendedor quando foi ele quem vendeu (TGFCAB.CODVEND) ou o cliente é da
   * carteira dele — a lista por cliente mostra o histórico do cliente, e o
   * detalhe precisa abrir o mesmo pedido.
   *
   * Com `{ escrita: true }`, o vendedor só pode operar em pedido de cliente
   * atualmente na carteira dele (`daCarteira`), não em cliente que saiu da
   * carteira mesmo que tenha `TGFCAB.CODVEND` antigo.
   *
   * Mensagem neutra e filtro `TIPMOV = 'P'` para não vazar existência de
   * `NUNOTA` alheio ou de documento que não é pedido.
   */
  async exigirPedido(
    usuario: Sessao,
    nunota: number,
    opcoes?: { escrita?: boolean },
  ): Promise<void> {
    if (this.backOffice(usuario)) return;

    if (usuario.perfil !== 'empresa' && usuario.perfil !== 'vendedor') {
      throw new ForbiddenException('Acesso negado.');
    }

    // T5: pedidos de teste usam NUNOTA sintético negativo e existem apenas
    // localmente em `mercadopago_orders` (nunca consultam o ERP).
    if (nunota < 0) {
      if (!this.prisma) {
        throw new ForbiddenException('Acesso negado.');
      }
      const pedidoTeste = await this.prisma.mercadopago_orders.findUnique({
        where: { nunota },
        select: { codparc: true },
      });
      const donoTeste =
        usuario.perfil === 'empresa' &&
        !!usuario.codparc &&
        Number(pedidoTeste?.codparc) === usuario.codparc;
      if (!donoTeste) throw new ForbiddenException('Acesso negado.');
      return;
    }

    const escrita = opcoes?.escrita ?? false;
    const meu = usuario.codvendSessao;
    const gw = this.clientesErp?.emUso() ? this.clientesErp : null;
    const pedido = gw
      ? await this.pedidoGateway(gw, usuario, nunota, escrita)
      : await this.sankhya.queryFirst<{
      codvend: number;
      codparc: number;
      da_carteira: number;
    }>(
      `select c.codvend, c.codparc,
              case when ${usuario.perfil === 'vendedor' && meu ? daCarteira('p', meu) : '1 = 0'} then 1 else 0 end as da_carteira
         from tgfcab c
         left join tgfpar p on p.codparc = c.codparc
        where c.nunota = ${sqlInt(nunota)} and c.tipmov = 'P'`,
    );

    let dono = false;
    if (usuario.perfil === 'empresa') {
      dono = !!usuario.codparc && Number(pedido?.codparc) === usuario.codparc;
    } else if (usuario.perfil === 'vendedor') {
      dono =
        !!meu &&
        (escrita
          ? Number(pedido?.da_carteira) === 1
          : Number(pedido?.codvend) === meu || Number(pedido?.da_carteira) === 1);
    }

    if (!dono) throw new ForbiddenException('Acesso negado.');
  }

  /**
   * O pedido lido pela API Gateway, no formato da consulta antiga. A carteira
   * só é conferida para vendedor, e na leitura do pedido que ele mesmo
   * vendeu ela nem é precisa.
   */
  private async pedidoGateway(
    gw: ClientesErpService,
    usuario: Sessao,
    nunota: number,
    escrita: boolean,
  ): Promise<{ codvend: number; codparc: number; da_carteira: number } | null> {
    const p = await gw.pedido(Number(nunota));
    if (!p) return null;
    const meu = usuario.codvendSessao;
    const precisa =
      usuario.perfil === 'vendedor' && !!meu && !!p.codparc && (escrita || p.codvend !== meu);
    const daCarteiraGw = precisa ? await gw.daCarteira(p.codparc!, meu!) : false;
    return {
      codvend: Number(p.codvend),
      codparc: Number(p.codparc),
      da_carteira: daCarteiraGw ? 1 : 0,
    };
  }

  /**
   * 403 se o usuário não pode alterar, confirmar ou descartar o pedido.
   * Ponto central de posse para operações de escrita em `/orders/:nunota`.
   */
  async exigirPedidoEscrita(usuario: Sessao, nunota: number): Promise<void> {
    return this.exigirPedido(usuario, nunota, { escrita: true });
  }

  /**
   * 403 se a sessão não for de empresa logada com CNPJ válido (14 dígitos) e
   * vínculo de cliente (`codparc`). Usado no pagamento online (Mercado Pago).
   */
  exigirEmpresaComCnpj(usuario: Sessao): { codparc: number; cnpj: string } {
    const cnpj = onlyDigits(usuario.documento ?? '');
    if (usuario.perfil !== 'empresa' || !usuario.codparc || !isCnpj(cnpj)) {
      throw new ForbiddenException(
        'Pagamento online disponível apenas para empresas autenticadas com CNPJ.',
      );
    }
    return { codparc: usuario.codparc, cnpj };
  }
}

/** Empresa padrão quando a sessão não tem vínculo explícito (mesma do login). */
function empresaPadrao(): number {
  return empresaPadraoErp();
}

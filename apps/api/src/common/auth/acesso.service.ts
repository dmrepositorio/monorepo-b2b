import { ForbiddenException, Injectable, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { SankhyaService, sqlInt } from '../../modules/sankhya/sankhya.service';
import { daCarteira } from '../../modules/sankhya/sankhya.repository';
import { isCnpj, onlyDigits } from '../utils/documento.util';
import type { Sessao } from './session.decorator';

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
 * para os demais é ignorado e o valor sai da sessão.
 */
@Injectable()
export class AcessoService {
  constructor(
    private readonly sankhya: SankhyaService,
    @Optional() private readonly prisma?: PrismaService,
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
   * vendedor (meta, agenda, check-in).
   */
  vendedor(usuario: Sessao, enviado?: number | null): number {
    if (this.backOffice(usuario)) {
      if (!enviado) throw new ForbiddenException('Informe o vendedor.');
      return enviado;
    }
    if (usuario.perfil === 'empresa' || !usuario.codvendSessao) {
      throw new ForbiddenException('Seu acesso não inclui dados de vendedor.');
    }
    return usuario.codvendSessao;
  }

  /**
   * O cliente que a operação deve usar: a empresa é sempre ela mesma; o
   * vendedor só usa cliente da carteira.
   */
  async cliente(usuario: Sessao, enviado?: number | null): Promise<number> {
    if (usuario.codparc) return usuario.codparc;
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
    if (usuario.codparc) return usuario.codparc;
    if (!enviado) return undefined;
    await this.exigirCliente(usuario, enviado);
    return enviado;
  }

  /** 403 se o cliente não é da carteira do vendedor (ou não é a empresa). */
  async exigirCliente(usuario: Sessao, codparc: number): Promise<void> {
    if (this.backOffice(usuario)) return;

    if (usuario.perfil === 'empresa') {
      if (usuario.codparc === Number(codparc)) return;
      throw new ForbiddenException('Este cliente não é a sua conta.');
    }

    // Cliente inexistente responde igual a cliente de outro vendedor: não
    // dizer o que existe na base de quem não tem acesso.
    const meu = usuario.codvendSessao;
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
        (usuario.perfil === 'empresa' || usuario.codparc != null) &&
        !!usuario.codparc &&
        Number(pedidoTeste?.codparc) === usuario.codparc;
      if (!donoTeste) throw new ForbiddenException('Acesso negado.');
      return;
    }

    const escrita = opcoes?.escrita ?? false;
    const meu = usuario.codvendSessao;
    const pedido = await this.sankhya.queryFirst<{
      codvend: number;
      codparc: number;
      da_carteira: number;
    }>(
      `select c.codvend, c.codparc,
              case when ${meu ? daCarteira('p', meu) : '1 = 0'} then 1 else 0 end as da_carteira
         from tgfcab c
         left join tgfpar p on p.codparc = c.codparc
        where c.nunota = ${sqlInt(nunota)} and c.tipmov = 'P'`,
    );

    let dono = false;
    if (usuario.perfil === 'empresa' || usuario.codparc != null) {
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
  const n = Number(process.env.EMPRESA_PADRAO_CODEMP ?? 1);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

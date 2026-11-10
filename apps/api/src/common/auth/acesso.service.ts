import { ForbiddenException, Injectable } from '@nestjs/common';
import { SankhyaService, sqlInt } from '../../modules/sankhya/sankhya.service';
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
  constructor(private readonly sankhya: SankhyaService) {}

  /** Admin e gestor trabalham pelo painel e enxergam todos. */
  backOffice(usuario: Sessao) {
    return usuario.perfil === 'admin' || usuario.perfil === 'gestor';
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

    const parceiro = await this.sankhya.queryFirst<{
      codvend: number | null;
      promotor: number | null;
    }>(
      `select codvend, ad_promotor as promotor from tgfpar where codparc = ${sqlInt(codparc)}`,
    );

    // Cliente inexistente responde igual a cliente de outro vendedor: não
    // dizer o que existe na base de quem não tem acesso.
    const meu = usuario.codvendSessao;
    if (!meu || (Number(parceiro?.codvend) !== meu && Number(parceiro?.promotor) !== meu)) {
      throw new ForbiddenException('Este cliente não está na sua carteira.');
    }
  }

  /**
   * 403 se o pedido não é do usuário: da empresa quando o CODPARC é o dela;
   * do vendedor quando foi ele quem vendeu (TGFCAB.CODVEND) ou o cliente é da
   * carteira dele — a lista por cliente mostra o histórico do cliente, e o
   * detalhe precisa abrir o mesmo pedido.
   */
  async exigirPedido(usuario: Sessao, nunota: number): Promise<void> {
    if (this.backOffice(usuario)) return;

    const pedido = await this.sankhya.queryFirst<{
      codvend: number;
      codparc: number;
      codvend_cliente: number | null;
      promotor_cliente: number | null;
    }>(
      `select c.codvend, c.codparc, p.codvend as codvend_cliente,
              p.ad_promotor as promotor_cliente
         from tgfcab c
         left join tgfpar p on p.codparc = c.codparc
        where c.nunota = ${sqlInt(nunota)}`,
    );

    const meu = usuario.codvendSessao;
    const dono =
      usuario.perfil === 'empresa'
        ? !!usuario.codparc && Number(pedido?.codparc) === usuario.codparc
        : !!meu &&
          (Number(pedido?.codvend) === meu ||
            Number(pedido?.codvend_cliente) === meu ||
            Number(pedido?.promotor_cliente) === meu);

    if (!dono) throw new ForbiddenException('Este pedido não é seu.');
  }
}

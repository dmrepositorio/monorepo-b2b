import { Injectable } from '@nestjs/common';
import { ComercialErpService, EmpresaErp } from '../erp-gateway/comercial-erp.service';

/**
 * Filiais do grupo.
 *
 * Existe porque `codemp` é obrigatório em praticamente toda rota de catálogo e
 * de pedido, e não havia de onde o front tirar a lista: o login devolve uma
 * empresa só, a do vínculo, mas a tela precisa deixar escolher a filial de
 * faturamento — o estoque e o preço mudam com ela.
 *
 * Vem do REST `/v1/empresas` da API Gateway.
 */
@Injectable()
export class CompanyService {
  constructor(private readonly erp: ComercialErpService) {}

  async list() {
    const empresas = await this.erp.empresas();
    return { empresas: empresas.map((e) => this.format(e)) };
  }

  private format(e: EmpresaErp) {
    return {
      codemp: Number(e.codemp),
      // NOMEFANTASIA é o que a tela mostra ("GOIÂNIA-GO"); razão social só
      // aparece em documento.
      nome: e.nomefantasia?.trim() || e.razaosocial?.trim() || null,
      razao_social: e.razaosocial?.trim() || null,
      cnpj: e.cgc?.trim() || null,
    };
  }
}

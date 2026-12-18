import { Injectable } from '@nestjs/common';
import type { ErpVendorData, Parceiro } from '../sankhya/sankhya.repository';

export type PerfilTipo = 'vendor' | 'company';

/**
 * Monta o objeto `usuario` que o app espera.
 *
 * Contrato do Flutter:
 *  - `codusu`, `codvend`, `empresa.codemp`, `centrocusto.codcencus` e
 *    `centrocusto.codcencuspai` passam por num.parse — não podem ser nulos;
 *  - `empresa.nomefantasia`, `empresa.razaosocial` e `empresa.cgc` são
 *    declarados `String` não-nulável em CompanyModel — null derruba o app
 *    com TypeError. Quem garante isso é o AuthService, abortando com 400
 *    antes de chegar aqui.
 */
@Injectable()
export class UserPayloadBuilder {
  build(params: {
    perfil: PerfilTipo;
    erp: ErpVendorData | null;
    codemp: number;
    codtabcalc: number;
    codusuFallback: number;
    codvend: number;
    nomeusuFallback: string | null;
    nomeFallback: string | null;
    emailFallback: string | null;
  }) {
    const { erp } = params;
    const isCompany = params.perfil === 'company';

    return {
      // Precedência do ERP sobre o cadastro local, igual ao
      // UserB2bRepository::fromIntegration (`$snk->x ?? $local`).
      // Para o vendedor isso significa nomeusu = NOMEUSU do TSIUSU
      // (ex.: 'GILLIARD.DEV'), não o nome da pessoa.
      codusu: erp?.codusu ?? params.codusuFallback,
      nomeusu: erp?.nomeusu ?? params.nomeusuFallback ?? null,
      nomeusucplt: erp?.nomeusucplt ?? params.nomeFallback ?? null,
      email: erp?.email ?? params.emailFallback ?? null,
      codvend: params.codvend,
      perfil: {
        perfil_desc: isCompany ? 'B2B' : 'Vendedor',
        // 'E' marca o perfil B2B no app; 'V' é o vendedor.
        perfil_valor: isCompany ? 'E' : 'V',
      },
      empresa: {
        // O vínculo local manda no CODEMP: é ele que fixa a empresa na
        // consulta ao ERP. O valor do ERP só entra quando não há vínculo.
        codemp: params.codemp || erp?.codemp || 0,
        codtabcalc: params.codtabcalc,
        cgc: erp?.cgc ?? null,
        nomefantasia: erp?.nomefantasia ?? null,
        razaosocial: erp?.razaosocial ?? null,
      },
      centrocusto: {
        codcencus: erp?.codcencus ?? 0,
        codcencuspai: erp?.codcencuspai ?? 0,
        descrcencus: erp?.descrcencus ?? null,
      },
      customer: null as Record<string, any> | null,
    };
  }

  /**
   * O TGFPAR guarda os nomes em caixa alta; a API antiga aplicava Title Case
   * em todo customer que saía do repositório (mb_convert_case).
   */
  titleCase(value: string | null | undefined): string | null {
    if (!value) return null;
    return value
      .toLocaleLowerCase('pt-BR')
      .replace(/(^|\s|\/|-)([\p{L}])/gu, (_, sep, chr) => sep + chr.toLocaleUpperCase('pt-BR'));
  }

  /** Achata o parceiro no formato `customer` com `endereco` aninhado. */
  formatCustomer(parceiro: Parceiro | null): Record<string, any> {
    const endereco = {
      cep: parceiro?.cep ?? null,
      codcid: parceiro?.codcid ?? null,
      codend: parceiro?.codend ?? null,
      codbai: parceiro?.codbai ?? null,
      numend: parceiro?.numend ?? null,
      complemento: parceiro?.complemento ?? null,
    };

    if (!parceiro) return { endereco };

    return {
      codparc: parceiro.codparc,
      nomeparc: this.titleCase(parceiro.nomeparc),
      razaosocial: parceiro.razaosocial,
      cgc_cpf: parceiro.cgc_cpf,
      email: parceiro.email,
      telefone: parceiro.telefone,
      tippessoa: parceiro.tippessoa,
      identinscestad: parceiro.identinscestad,
      ativo: parceiro.ativo === 'S',
      cliente: parceiro.cliente === 'S',
      fornecedor: parceiro.fornecedor === 'S',
      codvend: parceiro.codvend,
      codtab: parceiro.codtab,
      codreg: parceiro.codreg,
      endereco,
    };
  }
}

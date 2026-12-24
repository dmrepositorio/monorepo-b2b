import { Injectable } from '@nestjs/common';
import { GatewayClient, GatewayError } from './gateway.client';

/**
 * `CRUDServiceProvider.loadRecords` pela API Gateway (mesmo token do REST).
 *
 * Exceção ao "só REST" aprovada para leituras com filtro que a API REST não
 * tem (ex.: `GET /v1/parceiros/clientes` ignora código, CNPJ, nome e
 * vendedor). Só campos nativos das entidades — nada de AD_* nem funções da
 * Social —, sempre com parâmetros (`?`), nunca valor colado na expressão.
 * Gravação: REST e, quando ele não serve, `DatasetSaveService`.
 */
const SERVICO =
  '/gateway/v1/mge/service.sbr?serviceName=CRUDServiceProvider.loadRecords&outputType=json';

/** O serviço devolve 50 registros por página, fixo. */
export const POR_PAGINA_LR = 50;
/** Páginas buscadas ao mesmo tempo numa faixa. */
const PARALELO = 4;

export type ParametroLR = { valor: string | number; tipo: 'S' | 'I' | 'F' | 'D' };

export type ConsultaLR = {
  /** Entidade raiz (`Parceiro`, `Vendedor`...). */
  entidade: string;
  /** Campos da raiz, separados por vírgula. */
  campos: string;
  /** Entidades ligadas: `{ Cidade: 'NOMECID,UF' }` vira `Cidade_NOMECID`. */
  ligadas?: Record<string, string>;
  /** Expressão do filtro, com `this.CAMPO` e `?`. */
  expressao: string;
  parametros?: ParametroLR[];
  ordem: string;
  /** Leitura pesada (sincronização, indicadores): cede a vez à loja. */
  fundo?: boolean;
};

/** Linha com os nomes do serviço: `CODPARC`, `Cidade_NOMECID`. Vazio vira null. */
export type LinhaLR = Record<string, string | null>;

type RespostaLR = {
  status?: string;
  statusMessage?: string;
  responseBody?: {
    entities?: {
      hasMoreResult?: string | boolean;
      metadata?: { fields?: { field?: { name: string } | { name: string }[] } };
      entity?: Record<string, { $?: string }> | Record<string, { $?: string }>[];
    };
  };
};

@Injectable()
export class LoadRecordsService {
  constructor(private readonly gateway: GatewayClient) {}

  get disponivel(): boolean {
    return this.gateway.configurado;
  }

  /** Uma página (50 registros; `pagina` começa em 0). */
  async pagina(c: ConsultaLR, pagina: number): Promise<{ linhas: LinhaLR[]; temMais: boolean }> {
    const entity = [
      { path: '', fieldset: { list: c.campos } },
      ...Object.entries(c.ligadas ?? {}).map(([path, list]) => ({ path, fieldset: { list } })),
    ];
    const r = await this.gateway.servico<RespostaLR>(SERVICO, {
      serviceName: 'CRUDServiceProvider.loadRecords',
      requestBody: {
        dataSet: {
          rootEntity: c.entidade,
          includePresentationFields: 'N',
          offsetPage: String(pagina),
          orderByExpression: c.ordem,
          criteria: {
            expression: { $: c.expressao },
            parameter: (c.parametros ?? []).map((p) => ({ $: String(p.valor), type: p.tipo })),
          },
          entity,
        },
      },
    }, { leitura: true, fundo: c.fundo });
    if (r?.status !== '1') {
      throw new GatewayError(
        200,
        'LOAD_RECORDS',
        r?.statusMessage ?? null,
        `loadRecords ${c.entidade}: ${r?.statusMessage ?? 'resposta inválida'}`,
      );
    }
    return lerEntidades(r);
  }

  /**
   * `quantidade` registros a partir de `inicio` (posição na ordem da
   * consulta), juntando as páginas de 50 necessárias.
   */
  async faixa(
    c: ConsultaLR,
    inicio: number,
    quantidade: number,
  ): Promise<{ linhas: LinhaLR[]; temMais: boolean }> {
    if (quantidade <= 0) return { linhas: [], temMais: false };
    const primeira = Math.floor(inicio / POR_PAGINA_LR);
    const ultima = Math.floor((inicio + quantidade - 1) / POR_PAGINA_LR);
    const paginas = Array.from({ length: ultima - primeira + 1 }, (_, i) => primeira + i);
    const resultados: { linhas: LinhaLR[]; temMais: boolean }[] = new Array(paginas.length);
    let proxima = 0;
    // Para cedo quando uma página vem curta: as seguintes estariam vazias.
    let fim = paginas.length;
    const trabalhador = async () => {
      while (proxima < fim) {
        const i = proxima++;
        const r = await this.pagina(c, paginas[i]);
        resultados[i] = r;
        if (!r.temMais) fim = Math.min(fim, i + 1);
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(PARALELO, paginas.length) }, trabalhador),
    );
    const validos = resultados.slice(0, fim).filter(Boolean);
    const todas = validos.flatMap((r) => r.linhas);
    const desloc = inicio - primeira * POR_PAGINA_LR;
    const linhas = todas.slice(desloc, desloc + quantidade);
    const ultimaLida = validos[validos.length - 1];
    const temMais = todas.length > desloc + quantidade || (ultimaLida?.temMais ?? false);
    return { linhas, temMais };
  }

  /** Primeiro registro, ou null. */
  async primeiro(c: ConsultaLR): Promise<LinhaLR | null> {
    const { linhas } = await this.pagina(c, 0);
    return linhas[0] ?? null;
  }
}

/** Converte `f0`, `f1`... nos nomes do metadata. */
export function lerEntidades(r: RespostaLR): { linhas: LinhaLR[]; temMais: boolean } {
  const e = r?.responseBody?.entities;
  if (!e) return { linhas: [], temMais: false };
  const campos = e.metadata?.fields?.field;
  const nomes = (Array.isArray(campos) ? campos : campos ? [campos] : []).map((f) => f.name);
  const entidades = Array.isArray(e.entity) ? e.entity : e.entity ? [e.entity] : [];
  const linhas = entidades.map((ent) => {
    const l: LinhaLR = {};
    nomes.forEach((n, i) => {
      const v = ent[`f${i}`]?.$;
      l[n] = v === undefined || v === '' ? null : v;
    });
    return l;
  });
  const temMais = e.hasMoreResult === true || e.hasMoreResult === 'true';
  return { linhas, temMais };
}

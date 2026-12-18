import { HttpException, Injectable, Logger } from '@nestjs/common';
import axios, { AxiosInstance } from 'axios';
import { BuscaProdutosService } from '../catalogo-erp/busca-produtos.service';
import { CatalogoConfigService } from '../catalogo-erp/catalogo-config.service';
import { CatalogoErpService } from '../catalogo-erp/catalogo-erp.service';

type CatalogItem = {
  codigo: string;
  nome: string;
  categoria?: string;
  preco?: number;
  precoAtacado?: number;
  notas?: string;
};

/**
 * Catálogo de peças por veículo (serviço externo) casado com o estoque
 * da Social.
 *
 * O catálogo é outro universo de produtos: os códigos dele não são o CODPROD
 * daqui. A ponte são os códigos de fabricante que vêm no campo `notas`, que
 * aparecem dentro da REFERENCIA da Social precedidos da marca.
 */
@Injectable()
export class CatalogService {
  private readonly logger = new Logger(CatalogService.name);
  private readonly http: AxiosInstance;

  constructor(
    private readonly busca: BuscaProdutosService,
    private readonly erp: CatalogoErpService,
    private readonly config: CatalogoConfigService,
  ) {
    this.http = axios.create({
      baseURL: process.env.CATALOG_API_URL ?? '',
      headers: { 'X-Catalog-Api-Key': process.env.CATALOG_API_KEY ?? '' },
      timeout: 30_000,
    });
  }

  /**
   * Peças do veículo já cruzadas com o estoque.
   *
   * Devolve também o que não achamos: saber que a peça existe e não temos
   * é informação de venda, não erro.
   */
  async partsForVehicle(params: {
    marca: string;
    modelo: string;
    ano?: string;
    codemp: number;
    limit?: number;
  }) {
    const itens = await this.fetchCatalog(params);

    const grupos = itens.map((item, i) => ({
      chave: String(i),
      codigos: this.codigosFabricante(item.notas),
    }));

    // Uma consulta no espelho de produtos para todas as peças, e o saldo
    // dos encontrados ao vivo no ERP, numa leitura só.
    const achados = await this.busca.porReferencias(grupos);
    const saldo = await this.erp.disponivel(
      achados.map((p) => Number(p.codprod)),
      params.codemp,
      await this.config.locaisVenda(),
    );
    const encontrados = achados.map((p) => ({
      ...p,
      codprod: Number(p.codprod),
      disponivel: saldo.get(Number(p.codprod)) ?? 0,
    }));

    const porChave = new Map<string, typeof encontrados>();
    for (const produto of encontrados) {
      const lista = porChave.get(produto.chave) ?? [];
      lista.push(produto);
      porChave.set(produto.chave, lista);
    }

    const resultado = [];
    for (const [i, item] of itens.entries()) {
      const codigos = grupos[i].codigos;
      const produtos = porChave.get(String(i)) ?? [];

      resultado.push({
        catalogo: {
          codigo: item.codigo,
          nome: item.nome,
          categoria: item.categoria ?? null,
          preco_referencia: item.preco ?? null,
        },
        codigos_fabricante: codigos,
        produtos: produtos.map((p) => ({
          codprod: p.codprod,
          descrprod: p.descrprod,
          referencia: p.referencia?.trim() ?? null,
          unidade: p.codvol?.trim() ?? null,
          disponivel: Number(p.disponivel ?? 0),
        })),
      });
    }

    return resultado;
  }

  private async fetchCatalog(params: {
    marca: string;
    modelo: string;
    ano?: string;
    limit?: number;
  }): Promise<CatalogItem[]> {
    const esperas = [300, 900];
    let ultimoErro: any;

    for (let tentativa = 0; tentativa <= esperas.length; tentativa++) {
      try {
        const { data } = await this.http.get('/v1/pecas/por-veiculo', {
          params: {
            marca: params.marca,
            modelo: params.modelo,
            ...(params.ano ? { ano: params.ano } : {}),
            limit: params.limit ?? 40,
          },
        });

        return data?.items ?? [];
      } catch (error: any) {
        ultimoErro = error;
        const code = String(error?.code ?? '');
        const status = Number(error?.response?.status ?? 0);
        const transitorio =
          ['EAI_AGAIN', 'EAI_FAIL', 'ECONNRESET', 'ETIMEDOUT', 'ECONNREFUSED'].includes(code) ||
          (status >= 502 && status <= 504);

        if (tentativa < esperas.length && transitorio) {
          this.logger.warn(
            `catálogo falhou (${code || status}); repetindo (${tentativa + 1}/${esperas.length})`,
          );
          await new Promise((r) => setTimeout(r, esperas[tentativa]));
          continue;
        }
        break;
      }
    }

    const code = ultimoErro?.code ? ` code=${ultimoErro.code}` : '';
    const status = ultimoErro?.response?.status
      ? ` status=${ultimoErro.response.status}`
      : '';
    this.logger.error(
      `catálogo falhou (${this.http.defaults.baseURL || 'CATALOG_API_URL vazia'}${code}${status}): ${ultimoErro?.message}`,
    );
    throw new HttpException(
      'Catálogo de peças indisponível no momento.',
      502,
    );
  }

  /**
   * Códigos de fabricante do campo `notas`.
   *
   * Exige letra no código, ou 7+ dígitos. Código numérico curto colide entre
   * marcas: o '20214' casa com SHC20214 (bomba d'água), MLT20214 (terminal
   * axial) e DLRA20214 (radiador) ao mesmo tempo. Medido em 60 peças, essa
   * regra derrubou os falsos positivos de 16 para 6, custando 6 pontos de
   * cobertura (78% -> 72%).
   */
  private codigosFabricante(notas?: string): string[] {
    if (!notas) return [];

    const tokens = notas
      .split(/[\s/;,\r\n]+/)
      .map((t) => t.trim().toUpperCase())
      .filter(
        (t) =>
          /^[A-Z0-9.-]{5,20}$/.test(t) &&
          /[0-9]/.test(t) &&
          (/[A-Z]/.test(t) || t.replace(/\D/g, '').length >= 7),
      );

    return [...new Set(tokens)];
  }
}

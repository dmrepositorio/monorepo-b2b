import { Injectable, Logger } from '@nestjs/common';
import { BuscaProdutosService } from '../catalogo-erp/busca-produtos.service';

type MarcaContagem = { nome: string; produtos: number };

/**
 * Facet de marcas da tela de Pesquisa (`GE (16)`, `HELLA-LAMPADAS (30)`).
 *
 * A lista não vive numa tabela: `MARCA` é VARCHAR livre na TGFPRO, então
 * cada preenchimento é um `group by` sobre o espelho de produtos no Postgres
 * (`erp_produtos`, alimentado pela API Gateway). Mesmo assim o resultado fica
 * em memória (o mesmo padrão de Map+TTL do
 * PlateService; o projeto não tem Redis): a Pesquisa pede a facet junto
 * com a busca, e repetir 372ms a cada tecla não cabe.
 *
 * O cache enche na primeira chamada, não no boot: o processo não pode
 * ficar preso na query para subir. Enquanto está frio, o request espera
 * a agregação; os demais que chegam no meio compartilham a mesma Promise,
 * para não disparar duas varreduras. TTL de 12h — marca nova só aparece
 * depois.
 */
@Injectable()
export class BrandService {
  private readonly logger = new Logger(BrandService.name);
  private cache: { at: number; marcas: MarcaContagem[] } | null = null;
  private pending: Promise<MarcaContagem[]> | null = null;
  private readonly TTL = 12 * 60 * 60 * 1000;

  constructor(private readonly busca: BuscaProdutosService) {}

  async list(params: { search?: string; limit?: number }) {
    const todas = await this.todas();

    const alvo = params.search?.trim().toUpperCase();
    let marcas = alvo
      ? todas.filter((m) => m.nome.toUpperCase().includes(alvo))
      : todas;

    if (params.limit) marcas = marcas.slice(0, params.limit);

    return { marcas };
  }

  private async todas(): Promise<MarcaContagem[]> {
    if (this.cache && Date.now() - this.cache.at < this.TTL) {
      return this.cache.marcas;
    }
    if (this.pending) return this.pending;

    this.pending = this.carregar();
    try {
      return await this.pending;
    } finally {
      this.pending = null;
    }
  }

  private async carregar(): Promise<MarcaContagem[]> {
    const t0 = Date.now();
    const linhas = await this.busca.marcas();
    const marcas = linhas
      .map((l) => ({
        nome: (l.nome ?? '').trim(),
        produtos: Number(l.produtos) || 0,
      }))
      .filter((m) => m.nome.length > 0);

    this.cache = { at: Date.now(), marcas };
    this.logger.log(
      `facet de marcas: ${marcas.length} nomes em ${Date.now() - t0}ms (cache 12h)`,
    );
    return marcas;
  }
}

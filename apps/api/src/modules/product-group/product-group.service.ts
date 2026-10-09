import { Injectable } from '@nestjs/common';
import { GrupoProduto, SankhyaRepository } from '../sankhya/sankhya.repository';

/**
 * Categorias de produto — o carrossel da home e o filtro da busca.
 *
 * A árvore do TGFGRU tem 9.342 nós em 4 níveis, e cada nível significa uma
 * coisa diferente:
 *
 *   GRAU 1 (15 nós)    linha de veículo: LINHA LEVE, LINHA PESADA, LINHA MOTO
 *   GRAU 2 (80 nomes)  categoria de peça: FREIOS, INJEÇÃO ELETRÔNICA, CÂMBIO
 *   GRAU 3 (316)       subcategoria: SISTEMAS DE INJEÇÃO
 *   GRAU 4 (8.851)     analítico, onde o produto pendura: PLUG ELETRÔNICO
 *
 * O nível 2 é o que o catálogo exibe, e é o padrão daqui. Ele repete por linha
 * (ACESSÓRIOS existe embaixo de cada uma das 8 linhas), então a listagem
 * agrupa por nome e devolve os códigos juntos — é isso que deixa a tela
 * mostrar "Acessórios" uma vez e ainda filtrar todas as linhas.
 */
@Injectable()
export class ProductGroupService {
  constructor(private readonly repo: SankhyaRepository) {}

  async list(params: {
    grau?: number;
    codgrupai?: number;
    somenteCatalogo?: boolean;
  }) {
    const grau = params.grau ?? 2;

    const grupos = await this.repo.listarGruposProduto({
      grau,
      codgrupai: params.codgrupai,
      somenteCatalogo: params.somenteCatalogo,
    });

    return { grau, categorias: this.agrupar(grupos) };
  }

  /**
   * Junta os nós de mesmo nome numa categoria só.
   *
   * `codigos` vai plural de propósito: a busca aceita um código por vez, então
   * a tela que quiser "Acessórios de todas as linhas" precisa saber que são
   * vários nós.
   */
  private agrupar(grupos: GrupoProduto[]) {
    const porNome = new Map<
      string,
      { nome: string; codigos: number[]; codigo: number }
    >();

    for (const g of grupos) {
      const nome = g.descrgrupoprod?.trim();
      if (!nome) continue;

      const codigo = Number(g.codgrupoprod);
      const atual = porNome.get(nome);

      if (atual) atual.codigos.push(codigo);
      else porNome.set(nome, { nome, codigo, codigos: [codigo] });
    }

    return [...porNome.values()].sort((a, b) => a.nome.localeCompare(b.nome));
  }
}

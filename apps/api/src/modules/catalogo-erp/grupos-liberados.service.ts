import { Injectable } from '@nestjs/common';
import { CatalogoConfigService } from './catalogo-config.service';
import { CatalogoErpService, GrupoProdutoErp } from './catalogo-erp.service';

/** A árvore do TGFGRU muda pouco: relida a cada 12 h ou ao salvar a lista. */
const VALIDADE_ARVORE_MS = 12 * 60 * 60 * 1000;

/**
 * Grupos de produto liberados para a loja (`catalogo_grupos_liberados`).
 *
 * Cada grupo liberado leva a subárvore inteira. A subárvore sai da árvore
 * (CODGRUPAI), não do código: a máscara do grupo é configurável no Sankhya
 * (até 4 níveis de até 3 dígitos), então a faixa por posição só vale para o
 * ERP da Social (8 dígitos). Na SV Assistec o código tem 6 (990100).
 *
 * Sem lista, `permitidos()` devolve null e tudo segue a regra antiga.
 */
@Injectable()
export class GruposLiberadosService {
  private arvoreCache: { nos: GrupoProdutoErp[]; vence: number } | null = null;
  private arvorePendente: Promise<GrupoProdutoErp[]> | null = null;
  private permitidosCache: { chave: string; valor: Set<number> } | null = null;
  agora = () => Date.now();

  constructor(
    private readonly config: CatalogoConfigService,
    private readonly erp: CatalogoErpService,
  ) {}

  liberados(): Promise<number[] | null> {
    return this.config.gruposLiberados();
  }

  /** Códigos liberados mais toda a descendência; null = sem lista. */
  async permitidos(): Promise<Set<number> | null> {
    const liberados = await this.liberados();
    if (!liberados) return null;
    const nos = await this.arvore();
    const chave = liberados.join(',');
    if (this.permitidosCache?.chave === chave) return this.permitidosCache.valor;
    const valor = descendentes(nos, liberados);
    this.permitidosCache = { chave, valor };
    return valor;
  }

  async arvore(): Promise<GrupoProdutoErp[]> {
    if (this.arvoreCache && this.arvoreCache.vence > this.agora()) return this.arvoreCache.nos;
    if (!this.arvorePendente) {
      this.arvorePendente = this.erp
        .arvoreGrupos()
        .then((nos) => {
          this.arvoreCache = { nos, vence: this.agora() + VALIDADE_ARVORE_MS };
          this.permitidosCache = null;
          return nos;
        })
        .finally(() => {
          this.arvorePendente = null;
        });
    }
    return this.arvorePendente;
  }

  /** Subárvore de um grupo, já cortada pelos liberados; null = sem lista. */
  async subarvore(codgrupoprod: number): Promise<number[] | null> {
    const permitidos = await this.permitidos();
    if (!permitidos) return null;
    const nos = await this.arvore();
    return [...descendentes(nos, [codgrupoprod])].filter((c) => permitidos.has(c));
  }

  /** Para a lista salva: código, nome e se o grupo existe no ERP. */
  async ver() {
    const liberados = await this.liberados();
    if (!liberados) return { todos: true, grupos: [] };
    const nos = await this.arvore();
    const porCodigo = new Map(nos.map((n) => [n.codgrupoprod, n]));
    return {
      todos: false,
      grupos: liberados.map((c) => {
        const n = porCodigo.get(c);
        return { codigo: c, nome: n?.descrgrupoprod?.trim() ?? null, grau: n?.grau ?? null, existe: !!n };
      }),
    };
  }

  limpar() {
    this.arvoreCache = null;
    this.permitidosCache = null;
  }
}

/** Os códigos das raízes e de todos os descendentes delas (via CODGRUPAI). */
export function descendentes(nos: GrupoProdutoErp[], raizes: number[]): Set<number> {
  const filhos = new Map<number, number[]>();
  for (const n of nos) {
    if (n.codgrupai == null || n.codgrupai === n.codgrupoprod) continue;
    const l = filhos.get(n.codgrupai);
    if (l) l.push(n.codgrupoprod);
    else filhos.set(n.codgrupai, [n.codgrupoprod]);
  }
  const vistos = new Set<number>(raizes);
  const fila = [...raizes];
  while (fila.length) {
    const c = fila.pop() as number;
    for (const f of filhos.get(c) ?? []) {
      if (vistos.has(f)) continue;
      vistos.add(f);
      fila.push(f);
    }
  }
  return vistos;
}

/** Os códigos e todos os ancestrais deles (para saber que categoria tem produto). */
export function comAncestrais(nos: GrupoProdutoErp[], codigos: Iterable<number>): Set<number> {
  const pai = new Map(nos.map((n) => [n.codgrupoprod, n.codgrupai]));
  const vistos = new Set<number>();
  for (const c of codigos) {
    let atual: number | null | undefined = c;
    while (atual != null && !vistos.has(atual)) {
      vistos.add(atual);
      const p = pai.get(atual);
      atual = p === atual ? null : p;
    }
  }
  return vistos;
}

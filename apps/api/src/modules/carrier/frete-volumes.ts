import type { MedidasProdutoErp, UnidadeVendaRow } from '../catalogo-erp/catalogo-erp.service';
import type { VolumeFrete } from './conectores-frete';

/** Item do carrinho para o frete: quantidade na unidade escolhida. */
export type ItemFrete = { codprod: number; qtd: number; codvol?: string | null };

/** De onde veio o peso de um produto sem peso bruto no cadastro. */
export type FontePeso = 'liquido' | 'grupo' | 'padrao';

export type EstimativaPeso = {
  porGrupo: { codgrupoprod: number; peso: number }[];
  padrao: number | null;
};

export type VolumesPedido = {
  /** Peso total (kg), com os estimados. */
  peso: number;
  volumes: VolumeFrete[];
  /** Produtos sem peso nenhum (nem estimado): a cotação por pacote não vale. */
  semPeso: number[];
  /** Produtos com peso estimado (sem peso bruto no cadastro). */
  estimados: { codprod: number; fonte: FontePeso; peso: number }[];
};

/**
 * `codprod:qtd[:codvol]` separados por vírgula (query do GET), no máximo
 * 200 itens. Item inválido é recusado inteiro, para não cotar meio pedido.
 */
export function lerItensFrete(texto: string | undefined | null): ItemFrete[] | null {
  if (texto == null || !texto.trim()) return [];
  const partes = texto.split(',').map((p) => p.trim()).filter(Boolean);
  if (partes.length > 200) return null;
  const itens: ItemFrete[] = [];
  for (const p of partes) {
    const m = /^(\d{1,10}):(\d+(?:\.\d+)?)(?::([A-Za-z0-9]{1,6}))?$/.exec(p);
    if (!m) return null;
    const codprod = Number(m[1]);
    const qtd = Number(m[2]);
    if (!codprod || !(qtd > 0)) return null;
    itens.push({ codprod, qtd, codvol: m[3]?.toUpperCase() ?? null });
  }
  return itens;
}

/**
 * Volumes para os conectores (uma linha por produto, em unidades da padrão)
 * e o peso total. Medidas do ERP em mm viram cm; produto sem medida usa a
 * caixa padrão do painel. O valor de cada unidade (seguro) é o total do
 * pedido dividido pelas unidades: o GET do carrinho não traz preço por item.
 *
 * Sem peso bruto: o peso líquido do cadastro, senão o do grupo do produto
 * (painel), senão o padrão por unidade (painel).
 */
export function volumesDoPedido(
  itens: ItemFrete[],
  medidas: MedidasProdutoErp[],
  unidades: UnidadeVendaRow[],
  total: number,
  caixa: { altura: number; largura: number; comprimento: number },
  estimativa: EstimativaPeso = { porGrupo: [], padrao: null },
): VolumesPedido {
  const pesoGrupo = new Map(estimativa.porGrupo.map((g) => [g.codgrupoprod, g.peso]));
  const porProd = new Map(medidas.map((m) => [m.codprod, m]));
  const fatorDe = (codprod: number, codvol?: string | null) =>
    (codvol && unidades.find((u) => u.codprod === codprod && u.codvol === codvol)?.fator) || 1;

  // Mesmo produto em duas linhas soma.
  const qtdBase = new Map<number, number>();
  for (const i of itens) {
    qtdBase.set(i.codprod, (qtdBase.get(i.codprod) ?? 0) + i.qtd * fatorDe(i.codprod, i.codvol));
  }
  const totalUnidades = [...qtdBase.values()].reduce((s, q) => s + Math.ceil(q), 0);
  const valorUnit = totalUnidades > 0 && total > 0 ? total / totalUnidades : 0;

  let peso = 0;
  const volumes: VolumeFrete[] = [];
  const semPeso: number[] = [];
  const estimados: VolumesPedido['estimados'] = [];
  for (const [codprod, qtd] of qtdBase) {
    const m = porProd.get(codprod);
    const quantidade = Math.ceil(qtd);
    let pesoUnit = m?.pesobruto ?? null;
    if (!pesoUnit) {
      const grupo = m?.codgrupoprod != null ? pesoGrupo.get(m.codgrupoprod) : undefined;
      const fonte: FontePeso | null = m?.pesoliq ? 'liquido' : grupo ? 'grupo' : estimativa.padrao ? 'padrao' : null;
      if (!fonte) {
        semPeso.push(codprod);
        continue;
      }
      pesoUnit = fonte === 'liquido' ? m!.pesoliq! : fonte === 'grupo' ? grupo! : estimativa.padrao!;
      estimados.push({ codprod, fonte, peso: pesoUnit });
    }
    peso += pesoUnit * qtd;
    const temMedida = m?.altura && m?.largura && m?.espessura;
    volumes.push({
      id: String(codprod),
      quantidade,
      altura: temMedida ? m!.altura! / 10 : caixa.altura,
      largura: temMedida ? m!.largura! / 10 : caixa.largura,
      comprimento: temMedida ? m!.espessura! / 10 : caixa.comprimento,
      peso: pesoUnit,
      valor: valorUnit,
    });
  }
  return { peso: Math.round(peso * 1000) / 1000, volumes, semPeso, estimados };
}

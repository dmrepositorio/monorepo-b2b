import type { MedidasProdutoErp, UnidadeVendaRow } from '../catalogo-erp/catalogo-erp.service';
import type { VolumeFrete } from './conectores-frete';

/** Item do carrinho para o frete: quantidade na unidade escolhida. */
export type ItemFrete = { codprod: number; qtd: number; codvol?: string | null };

export type VolumesPedido = {
  /** Peso bruto total (kg), só dos produtos com peso no cadastro. */
  peso: number;
  volumes: VolumeFrete[];
  /** Produtos sem peso bruto no cadastro: a cotação por pacote não vale. */
  semPeso: number[];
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
 */
export function volumesDoPedido(
  itens: ItemFrete[],
  medidas: MedidasProdutoErp[],
  unidades: UnidadeVendaRow[],
  total: number,
  caixa: { altura: number; largura: number; comprimento: number },
): VolumesPedido {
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
  for (const [codprod, qtd] of qtdBase) {
    const m = porProd.get(codprod);
    const quantidade = Math.ceil(qtd);
    if (!m?.pesobruto) {
      semPeso.push(codprod);
      continue;
    }
    peso += m.pesobruto * qtd;
    const temMedida = m.altura && m.largura && m.espessura;
    volumes.push({
      id: String(codprod),
      quantidade,
      altura: temMedida ? m.altura! / 10 : caixa.altura,
      largura: temMedida ? m.largura! / 10 : caixa.largura,
      comprimento: temMedida ? m.espessura! / 10 : caixa.comprimento,
      peso: m.pesobruto,
      valor: valorUnit,
    });
  }
  return { peso: Math.round(peso * 1000) / 1000, volumes, semPeso };
}

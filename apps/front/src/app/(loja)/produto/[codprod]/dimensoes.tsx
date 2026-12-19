import {
  ArrowsHorizontal,
  ArrowsVertical,
  Barbell,
  Package,
  Scales,
  StackSimple,
} from '@phosphor-icons/react/dist/ssr';
import type { DimensoesProduto } from '@/lib/api/types';

/**
 * Medidas e pesos do cadastro do ERP.
 *
 * O card aparece em **todo** produto, com os rótulos sempre visíveis e o valor
 * em branco quando o cadastro não tem. É informação que o cliente procura, e
 * esconder o rótulo faria parecer que a peça não tem peso — em vez de deixar
 * claro que o dado falta.
 *
 * Cobertura medida sobre os 166.962 ativos de revenda: altura, largura e
 * espessura em 1,6%; peso bruto em 46%; peso líquido em 40%.
 */

/** `1,5` e não `1.50000` — o ERP guarda com muitas casas. */
function numero(valor: number | null | undefined, casas = 2): string | null {
  if (valor === null || valor === undefined) return null;
  return valor.toLocaleString('pt-BR', { maximumFractionDigits: casas });
}

export function Dimensoes({
  dimensoes,
  unidade,
  agrupamentoMinimo,
}: {
  dimensoes?: DimensoesProduto;
  unidade: string | null;
  agrupamentoMinimo: number | null;
}) {
  const d = dimensoes;

  const itens = [
    { Icone: ArrowsVertical, rotulo: 'Altura', valor: sufixo(numero(d?.altura_mm, 1), 'mm') },
    { Icone: ArrowsHorizontal, rotulo: 'Largura', valor: sufixo(numero(d?.largura_mm, 1), 'mm') },
    { Icone: StackSimple, rotulo: 'Espessura', valor: sufixo(numero(d?.espessura_mm, 1), 'mm') },
    { Icone: Barbell, rotulo: 'Peso bruto', valor: sufixo(numero(d?.peso_bruto_kg, 3), 'kg') },
    { Icone: Scales, rotulo: 'Peso líquido', valor: sufixo(numero(d?.peso_liquido_kg, 3), 'kg') },
    {
      Icone: Package,
      rotulo: 'Embalagem',
      // Sem agrupamento o produto é vendido avulso, na unidade dele.
      valor: agrupamentoMinimo
        ? `${agrupamentoMinimo} ${unidade ?? 'un'}`
        : (unidade ?? null),
    },
  ];

  return (
    <section className="rounded-card-lg border border-line bg-card p-5 loja:px-6">
      <h2 className="text-[12.5px] font-extrabold uppercase tracking-[.12em] text-ink-2">
        Dimensões
      </h2>
      <div className="mt-3.5 flex flex-wrap gap-2">
        {itens.map(({ Icone, rotulo, valor }) => (
          <span
            key={rotulo}
            className="inline-flex items-center gap-[7px] rounded-[10px] border border-line-strong px-3 py-2 text-[12.5px] text-ink-2"
          >
            <Icone size={15} color="rgb(var(--cor-primaria))" />
            {rotulo}
            {valor ? (
              <span className="font-extrabold text-ink">{valor}</span>
            ) : (
              <span className="text-disabled">—</span>
            )}
          </span>
        ))}
      </div>
    </section>
  );
}

function sufixo(valor: string | null, un: string): string | null {
  return valor ? `${valor} ${un}` : null;
}

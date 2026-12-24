import { moeda } from '@/lib/moeda';
import type { ItemRanking } from '../../lib/api';

/** Os maiores em barras; é uma tabela, então o leitor de tela lê os mesmos números. */
export function Ranking({
  titulo,
  coluna,
  unidade,
  itens,
}: {
  titulo: string;
  coluna: string;
  unidade: (n: number) => string;
  itens: ItemRanking[];
}) {
  const maior = Math.max(...itens.map((i) => i.valor), 1);
  return (
    <table className="ranking">
      <caption className="sr-only">{titulo}</caption>
      <thead className="sr-only">
        <tr>
          <th scope="col">{coluna}</th>
          <th scope="col">Valor vendido</th>
        </tr>
      </thead>
      <tbody>
        {itens.map((i) => (
          <tr key={i.codigo}>
            <th scope="row">
              <span className="ranking-nome">{i.nome}</span>
              <small className="muted">{unidade(i.quantidade)}</small>
              <span className="ranking-barra" aria-hidden>
                <span style={{ width: `${Math.max((i.valor / maior) * 100, 0.5)}%` }} />
              </span>
            </th>
            <td>{moeda(i.valor)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

import { useState, type FormEvent } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { dividirMes, MESES } from '@/lib/metas';
import { moeda } from '@/lib/moeda';
import { apiErrorMessage, type AlteracaoMeta } from '../../lib/api';
import { calcular, CamposGerar, formGerarInicial } from './CamposGerar';
import type { LinhaMetas } from './linhas';

/** Assistente do Sankhya: meta da equipe por mês, dividida entre os vendedores da lista. */
export function GerarMetas({
  ano,
  primeiroEditavel,
  linhas,
  foraDaLista,
  gravar,
  aoFechar,
  aoGravar,
}: {
  ano: number;
  primeiroEditavel: number;
  /** Quem está na lista filtrada: é entre eles que a meta é dividida. */
  linhas: LinhaMetas[];
  /** Os demais: a meta deles não muda. */
  foraDaLista: LinhaMetas[];
  gravar: (ano: number, metas: AlteracaoMeta[]) => Promise<unknown>;
  aoFechar: () => void;
  aoGravar: (mensagem: string) => void;
}) {
  const [form, setForm] = useState(() => formGerarInicial(primeiroEditavel));
  const [divisao, setDivisao] = useState<'igual' | 'atual'>('igual');
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const alvo = MESES.map((_, i) => i).filter((i) => i + 1 >= form.primeiro && i + 1 <= form.ultimo);
  const quem = linhas.filter((l) => alvo.every((i) => l.meses[i].editavel));
  const divididas = linhas.length - quem.length;
  const livre = (l: LinhaMetas, i: number) => !form.manter || l.meses[i].valor <= 0;
  // Só conta o percentual de quem vai receber meta nova.
  const temPercentual =
    quem.length > 0 &&
    alvo.every((i) => {
      const livres = quem.filter((l) => livre(l, i));
      return !livres.length || livres.some((l) => l.meses[i].percentual > 0);
    }) &&
    alvo.some((i) => quem.some((l) => livre(l, i)));
  const modo = temPercentual ? divisao : 'igual';
  const calculo = calcular(form);

  const previa =
    'meses' in calculo && quem.length
      ? alvo.map((i) => {
          const total = calculo.meses[i] ?? 0;
          return { i, total, ...dividirMes(total, quem.map((l) => l.meses[i]), modo, form.manter) };
        })
      : [];
  const metas: AlteracaoMeta[] = previa.flatMap(({ i, valores }) =>
    quem.flatMap((l, n) =>
      valores[n] === l.meses[i].valor
        ? []
        : [{ codvend: l.codvend, mes: i + 1, valor: valores[n], anterior: l.meses[i].valor }],
    ),
  );
  const temMantido = previa.some((p) => p.mantido > 0);
  const trocadas = metas.filter((m) => m.anterior > 0).length;
  const foraComMeta = foraDaLista.filter((l) => alvo.some((i) => l.meses[i].valor > 0)).length;

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if ('erro' in calculo) {
      setErro(calculo.erro);
      return;
    }
    if (!metas.length) {
      setErro(
        temMantido
          ? 'Nada a gravar: as metas já cadastradas cobrem esse total, ou todos já têm meta nesses meses.'
          : 'As metas já estão com esses valores.',
      );
      return;
    }
    setErro(null);
    setSalvando(true);
    try {
      await gravar(ano, metas);
      const n = new Set(metas.map((m) => m.codvend)).size;
      const ate = form.ultimo > form.primeiro ? ` a ${MESES[form.ultimo - 1].toLowerCase()}` : '';
      aoGravar(
        `Metas de ${MESES[form.primeiro - 1].toLowerCase()}${ate} de ${ano} gravadas no Sankhya para ${n} ${n === 1 ? 'vendedor' : 'vendedores'}.`,
      );
    } catch (err) {
      setErro(apiErrorMessage(err, 'Não foi possível gravar as metas'));
      setSalvando(false);
    }
  }

  return (
    <Dialog open onOpenChange={(a) => (!a && !salvando ? aoFechar() : undefined)}>
      <DialogContent className="max-w-2xl">
        <form onSubmit={enviar} className="grid min-w-0 gap-4" noValidate>
          <DialogHeader>
            <DialogTitle>Gerar metas de {ano}</DialogTitle>
            <DialogDescription>
              Informe a meta da equipe. Ela é dividida entre{' '}
              {quem.length === 1 ? 'o vendedor' : `os ${quem.length} vendedores`} da lista, conforme os
              filtros da tela.
            </DialogDescription>
          </DialogHeader>

          <CamposGerar
            form={form}
            aoMudar={(f) => {
              setErro(null);
              setForm(f);
            }}
            primeiroEditavel={primeiroEditavel}
            rotuloValor="Meta da equipe no primeiro mês (R$)"
          />

          <fieldset className="grid gap-2 border-0 p-0 text-sm">
            <legend className="mb-2 p-0 font-medium">Como dividir</legend>
            <label className="flex items-center gap-2">
              <input type="radio" name="divisao" checked={modo === 'igual'} onChange={() => setDivisao('igual')} />
              Partes iguais
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="divisao"
                checked={modo === 'atual'}
                disabled={!temPercentual}
                onChange={() => setDivisao('atual')}
              />
              <span>
                Pelos percentuais que já estão no Sankhya
                {!temPercentual ? <span className="muted"> (não há nesses meses)</span> : null}
              </span>
            </label>
          </fieldset>

          {previa.length ? (
            <div
              className="table-wrap max-sm:[&_td]:px-2 max-sm:[&_td]:text-[13px] max-sm:[&_th]:px-2"
              tabIndex={0}
              role="region"
              aria-label="Prévia das metas"
            >
              <table>
                <thead>
                  <tr>
                    <th>Mês</th>
                    <th>Meta da equipe</th>
                    {temMantido ? <th>Já cadastrado</th> : null}
                    <th>
                      {temMantido ? 'Para quem está sem meta' : modo === 'igual' ? 'Para cada um' : 'Do menor ao maior'}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {previa.map(({ i, total, mantido, novos }) => {
                    const menor = Math.min(...novos);
                    const maior = Math.max(...novos);
                    return (
                      <tr key={i}>
                        <td>{MESES[i]}</td>
                        <td>{moeda(total)}</td>
                        {temMantido ? <td>{mantido > 0 ? moeda(mantido) : '–'}</td> : null}
                        <td>
                          {!novos.length || maior <= 0 ? (
                            <span className="muted">Nada muda</span>
                          ) : modo === 'igual' ? (
                            moeda(menor)
                          ) : (
                            `${moeda(menor)} a ${moeda(maior)}`
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}

          {trocadas ? (
            <p>
              <strong>{trocadas}</strong>{' '}
              {trocadas === 1 ? 'meta que já existe será trocada.' : 'metas que já existem serão trocadas.'}
            </p>
          ) : null}
          {foraComMeta ? (
            <p className="muted">
              {foraComMeta === 1
                ? '1 vendedor fora da lista tem meta nesses meses e não muda.'
                : `${foraComMeta} vendedores fora da lista têm meta nesses meses e não mudam.`}
            </p>
          ) : null}
          {divididas ? (
            <p className="muted">
              {divididas === 1 ? '1 vendedor fica' : `${divididas} vendedores ficam`} de fora: a meta está
              dividida em várias linhas no Sankhya.
            </p>
          ) : null}
          {erro ? <p className="error" role="alert">{erro}</p> : null}

          <DialogFooter className="gap-2 sm:space-x-0">
            <button type="button" className="btn" onClick={aoFechar} disabled={salvando}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={salvando || !quem.length}>
              {salvando ? 'Gravando…' : 'Gravar no Sankhya'}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

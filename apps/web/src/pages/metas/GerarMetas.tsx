import { useState, type FormEvent } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { MESES, repartir } from '@/lib/metas';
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

  const alvo = MESES.map((_, i) => i).filter((i) => i + 1 >= form.primeiro);
  const quem = linhas.filter((l) => alvo.every((i) => l.meses[i].editavel));
  const divididas = linhas.length - quem.length;
  const temPercentual = alvo.every((i) => quem.some((l) => l.meses[i].percentual > 0));
  const modo = temPercentual ? divisao : 'igual';
  const calculo = calcular(form);

  const metas: AlteracaoMeta[] = [];
  if ('meses' in calculo && quem.length) {
    for (const i of alvo) {
      const partes = repartir(
        calculo.meses[i] ?? 0,
        quem.map((l) => (modo === 'igual' ? 1 : l.meses[i].percentual)),
      );
      quem.forEach((l, n) => {
        if (partes[n] !== l.meses[i].valor) {
          metas.push({ codvend: l.codvend, mes: i + 1, valor: partes[n], anterior: l.meses[i].valor });
        }
      });
    }
  }
  const trocadas = metas.filter((m) => m.anterior > 0).length;
  const foraComMeta = foraDaLista.filter((l) => alvo.some((i) => l.meses[i].valor > 0)).length;

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if ('erro' in calculo) {
      setErro(calculo.erro);
      return;
    }
    if (!metas.length) {
      setErro('As metas já estão com esses valores.');
      return;
    }
    setErro(null);
    setSalvando(true);
    try {
      await gravar(ano, metas);
      aoGravar(
        `Metas de ${MESES[form.primeiro - 1].toLowerCase()}${form.primeiro < 12 ? ' a dezembro' : ''} de ${ano} gravadas no Sankhya para ${quem.length} ${quem.length === 1 ? 'vendedor' : 'vendedores'}.`,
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

          {'meses' in calculo && quem.length ? (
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
                    <th>{modo === 'igual' ? 'Para cada um' : 'Do menor ao maior'}</th>
                  </tr>
                </thead>
                <tbody>
                  {alvo.map((i) => {
                    const total = calculo.meses[i] ?? 0;
                    const p = repartir(total, quem.map((l) => (modo === 'igual' ? 1 : l.meses[i].percentual)));
                    return (
                      <tr key={i}>
                        <td>{MESES[i]}</td>
                        <td>{moeda(total)}</td>
                        <td>
                          {modo === 'igual'
                            ? moeda(Math.min(...p))
                            : `${moeda(Math.min(...p))} a ${moeda(Math.max(...p))}`}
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

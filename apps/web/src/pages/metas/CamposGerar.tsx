import { gerarMeses, MESES, type Aumento } from '@/lib/metas';
import { lerMoeda } from '@/lib/moeda';

export type FormGerar = { primeiro: number; valor: string; aumento: Aumento; acrescimo: string };

export const formGerarInicial = (primeiro: number): FormGerar => ({
  primeiro,
  valor: '',
  aumento: 'nenhum',
  acrescimo: '',
});

const MAXIMO = 999_999_999.99;

/** Os meses calculados, ou a mensagem do que falta preencher. */
export function calcular(f: FormGerar): { meses: (number | null)[] } | { erro: string } {
  const valor = lerMoeda(f.valor);
  if (!valor) return { erro: 'Informe a meta do primeiro mês, como 150.000,00.' };
  const acrescimo = f.aumento === 'nenhum' ? 0 : lerMoeda(f.acrescimo);
  if (acrescimo === null) return { erro: 'Informe o acréscimo, como 5 ou 1.000,00.' };
  const meses = gerarMeses({ primeiro: f.primeiro, valor, aumento: f.aumento, acrescimo });
  if (meses.some((m) => m !== null && m > MAXIMO)) return { erro: 'Com esse acréscimo, a meta passa do limite.' };
  return { meses };
}

/** Campos do assistente de metas do Sankhya: a partir de, valor e aumento por mês. */
export function CamposGerar({
  form,
  aoMudar,
  primeiroEditavel,
  rotuloValor,
}: {
  form: FormGerar;
  aoMudar: (f: FormGerar) => void;
  primeiroEditavel: number;
  rotuloValor: string;
}) {
  return (
    <div className="form-grid">
      <label>
        A partir de
        <select value={form.primeiro} onChange={(e) => aoMudar({ ...form, primeiro: Number(e.target.value) })}>
          {MESES.map((m, i) =>
            i + 1 >= primeiroEditavel ? (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ) : null,
          )}
        </select>
      </label>
      <label>
        {rotuloValor}
        <input
          inputMode="decimal"
          autoComplete="off"
          placeholder="150.000,00"
          value={form.valor}
          onChange={(e) => aoMudar({ ...form, valor: e.target.value })}
        />
      </label>
      <label>
        Aumento a cada mês
        <select value={form.aumento} onChange={(e) => aoMudar({ ...form, aumento: e.target.value as Aumento })}>
          <option value="nenhum">Não aumentar</option>
          <option value="valor">Em reais</option>
          <option value="percentual">Em porcentagem</option>
        </select>
      </label>
      {form.aumento !== 'nenhum' ? (
        <label>
          {form.aumento === 'valor' ? 'Acréscimo (R$)' : 'Acréscimo (%)'}
          <input
            inputMode="decimal"
            autoComplete="off"
            placeholder={form.aumento === 'valor' ? '1.000,00' : '5'}
            value={form.acrescimo}
            onChange={(e) => aoMudar({ ...form, acrescimo: e.target.value })}
          />
        </label>
      ) : null}
    </div>
  );
}

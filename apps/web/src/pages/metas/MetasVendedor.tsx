import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { confirmar } from '@/lib/dialogos';
import { MESES } from '@/lib/metas';
import { lerMoeda, moeda } from '@/lib/moeda';
import { apiErrorMessage, listMetas, type AlteracaoMeta, type MetaMes } from '../../lib/api';
import { calcular, CamposGerar, formGerarInicial } from './CamposGerar';
import { limitesAno, type LinhaMetas } from './linhas';

const VAZIO: MetaMes = { valor: 0, percentual: 0, editavel: true };
const emTexto = (v: number) => (v > 0 ? v.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '');
const ler = (t: string) => (t.trim() ? lerMoeda(t) : 0);

/** Os 12 meses de um vendedor: consulta de qualquer ano e alteração dos meses abertos. */
export function MetasVendedor({
  linha,
  anoInicial,
  podeEditar,
  gravar,
  aoFechar,
}: {
  linha: LinhaMetas;
  anoInicial: number;
  podeEditar: boolean;
  gravar: (ano: number, metas: AlteracaoMeta[]) => Promise<unknown>;
  aoFechar: () => void;
}) {
  const [ano, setAno] = useState(anoInicial);
  // Só o que foi digitado; o resto vem sempre do Sankhya.
  const [textos, setTextos] = useState<Record<number, string>>({});
  const [gerar, setGerar] = useState<ReturnType<typeof formGerarInicial> | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const metas = useQuery({ queryKey: ['metas', ano], queryFn: () => listMetas(ano) });
  const primeiro = metas.data?.primeiro_mes_editavel ?? 13;
  const doVendedor = metas.data?.vendedores.find((v) => v.codvend === linha.codvend)?.meses;
  const meses = MESES.map((nome, i) => {
    const atual = doVendedor?.[i] ?? VAZIO;
    const texto = textos[i + 1] ?? emTexto(atual.valor);
    return { mes: i + 1, nome, atual, texto, valor: ler(texto), aberto: podeEditar && i + 1 >= primeiro && atual.editavel };
  });
  const mudados = meses.filter((m) => m.valor !== m.atual.valor);
  const total = meses.reduce((s, m) => s + (m.valor ?? 0), 0);
  const abertos = meses.some((m) => m.aberto);
  const [min, max] = limitesAno();

  function irPara(a: number) {
    setAno(a);
    setGerar(null);
    setErro(null);
    setAviso(null);
  }
  async function fechar() {
    if (salvando) return;
    if (
      mudados.length &&
      !(await confirmar({
        titulo: 'Sair sem gravar?',
        descricao: 'As metas alteradas nesta janela ainda não foram para o Sankhya.',
        acao: 'Sair sem gravar',
        perigo: true,
      }))
    ) {
      return;
    }
    aoFechar();
  }
  function preencher() {
    if (!gerar) return;
    const r = calcular(gerar);
    if ('erro' in r) {
      setErro(r.erro);
      return;
    }
    const novos = meses.flatMap((m) => {
      const v = r.meses[m.mes - 1];
      return v !== null && m.aberto && !(gerar.manter && m.atual.valor > 0) ? [[m.mes, emTexto(v)]] : [];
    });
    if (!novos.length) {
      setErro('Todos esses meses já têm meta. Desmarque "Manter as metas já cadastradas" para trocar.');
      return;
    }
    setErro(null);
    setTextos((t) => ({ ...t, ...Object.fromEntries(novos) }));
    setGerar(null);
    setAviso(`${novos.length === 1 ? '1 mês preenchido' : `${novos.length} meses preenchidos`}. Confira e grave.`);
  }
  async function enviar(e: FormEvent) {
    e.preventDefault();
    setAviso(null);
    const invalido = meses.find((m) => m.valor === null);
    if (invalido) {
      setErro(`Valor inválido em ${invalido.nome.toLowerCase()}. Use um número como 150.000,00.`);
      return;
    }
    if (!mudados.length) return;
    setErro(null);
    setSalvando(true);
    try {
      await gravar(
        ano,
        mudados.map((m) => ({ codvend: linha.codvend, mes: m.mes, valor: m.valor ?? 0, anterior: m.atual.valor })),
      );
      setTextos({});
      setAviso(`Metas de ${ano} gravadas no Sankhya.`);
    } catch (err) {
      setErro(apiErrorMessage(err, 'Não foi possível gravar as metas'));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Dialog open onOpenChange={(a) => (!a ? void fechar() : undefined)}>
      <DialogContent className="max-w-2xl">
        <form onSubmit={enviar} className="grid min-w-0 gap-4" noValidate>
          <DialogHeader>
            <DialogTitle>Metas de {linha.nome}</DialogTitle>
            <DialogDescription>
              {!podeEditar || primeiro > 12
                ? 'Só consulta.'
                : primeiro > 1
                  ? `Dá para alterar de ${MESES[primeiro - 1].toLowerCase()} em diante, como no Sankhya.`
                  : 'Todos os meses podem ser alterados.'}
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className="btn"
                aria-label="Ano anterior"
                disabled={ano <= min || !!mudados.length || salvando}
                onClick={() => irPara(ano - 1)}
              >
                <ChevronLeft className="h-4 w-4" aria-hidden />
              </button>
              <strong className="min-w-14 text-center text-lg" aria-live="polite">{ano}</strong>
              <button
                type="button"
                className="btn"
                aria-label="Próximo ano"
                disabled={ano >= max || !!mudados.length || salvando}
                onClick={() => irPara(ano + 1)}
              >
                <ChevronRight className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <span>
              Total do ano <strong>{moeda(total)}</strong>
            </span>
          </div>

          {metas.isLoading ? <p className="muted">Carregando…</p> : null}
          {metas.error ? (
            <p className="error" role="alert">
              Não foi possível carregar as metas: {apiErrorMessage(metas.error, 'erro inesperado')}
            </p>
          ) : null}

          {metas.data && abertos ? (
            gerar ? (
              <fieldset className="grid min-w-0 gap-3 rounded-md border p-4">
                <legend className="px-1 font-medium">Gerar metas</legend>
                <CamposGerar
                  form={gerar}
                  aoMudar={setGerar}
                  primeiroEditavel={primeiro}
                  rotuloValor="Meta do primeiro mês (R$)"
                />
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn btn-primary" onClick={preencher}>
                    Preencher meses
                  </button>
                  <button type="button" className="btn" onClick={() => setGerar(null)}>
                    Cancelar
                  </button>
                </div>
              </fieldset>
            ) : (
              <button
                type="button"
                className="btn justify-self-start"
                disabled={salvando}
                onClick={() => {
                  setAviso(null);
                  setGerar(formGerarInicial(primeiro));
                }}
              >
                Gerar metas
              </button>
            )
          ) : null}

          {metas.data ? (
            <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
              {meses.map((m) => (
                <div key={m.mes} className="grid content-start gap-1 text-sm">
                  {m.aberto ? (
                    <>
                      <label htmlFor={`meta-${m.mes}`}>{m.nome}</label>
                      <input
                        id={`meta-${m.mes}`}
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder="Sem meta"
                        value={m.texto}
                        disabled={salvando}
                        aria-invalid={m.valor === null || undefined}
                        onChange={(e) => {
                          setAviso(null);
                          setTextos((t) => ({ ...t, [m.mes]: e.target.value }));
                        }}
                      />
                    </>
                  ) : (
                    <>
                      <span>{m.nome}</span>
                      <span className={m.atual.valor > 0 ? 'py-1.5 font-medium' : 'muted py-1.5'}>
                        {m.atual.valor > 0 ? moeda(m.atual.valor) : 'Sem meta'}
                      </span>
                    </>
                  )}
                  <small className="muted text-[13px]">
                    {!m.atual.editavel
                      ? 'Dividida no Sankhya, altere por lá'
                      : m.valor !== m.atual.valor
                        ? `Era ${m.atual.valor > 0 ? moeda(m.atual.valor) : 'sem meta'}`
                        : m.atual.valor > 0 && m.atual.percentual > 0
                          ? `${m.atual.percentual.toLocaleString('pt-BR')}% da equipe`
                          : ''}
                  </small>
                </div>
              ))}
            </div>
          ) : null}

          {erro ? <p className="error" role="alert">{erro}</p> : null}
          {aviso ? <p className="status-ok" role="status">{aviso}</p> : null}

          <DialogFooter className="gap-2 sm:space-x-0">
            {mudados.length ? (
              <button
                type="button"
                className="btn"
                disabled={salvando}
                onClick={() => {
                  setTextos({});
                  setErro(null);
                  setAviso(null);
                }}
              >
                Desfazer
              </button>
            ) : null}
            <button type="button" className="btn" onClick={() => void fechar()} disabled={salvando}>
              Fechar
            </button>
            {abertos ? (
              <button type="submit" className="btn btn-primary" disabled={salvando || !mudados.length || !!gerar}>
                {salvando ? 'Gravando…' : 'Gravar no Sankhya'}
              </button>
            ) : null}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

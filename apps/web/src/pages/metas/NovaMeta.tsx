import { useState, type FormEvent } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { SelecaoBusca } from '@/components/ui/selecao-busca';
import { MESES } from '@/lib/metas';
import { lerMoeda, moeda } from '@/lib/moeda';
import { TIPOS_VENDEDOR } from '@/lib/vendedores';
import { apiErrorMessage, type AlteracaoMeta } from '../../lib/api';
import type { LinhaMetas } from './linhas';

/** Meta de um vendedor em um mês só; os outros meses e vendedores não mudam. */
export function NovaMeta({
  ano,
  primeiroEditavel,
  linhas,
  inicial,
  gravar,
  aoFechar,
  aoGravar,
}: {
  ano: number;
  primeiroEditavel: number;
  linhas: LinhaMetas[];
  inicial: number | null;
  gravar: (ano: number, metas: AlteracaoMeta[]) => Promise<unknown>;
  aoFechar: () => void;
  aoGravar: (mensagem: string) => void;
}) {
  const [codvend, setCodvend] = useState(inicial);
  const [mes, setMes] = useState(primeiroEditavel);
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const linha = linhas.find((l) => l.codvend === codvend);
  const atual = linha?.meses[mes - 1];
  const nomeMes = MESES[mes - 1].toLowerCase();

  async function enviar(e: FormEvent) {
    e.preventDefault();
    const valor = lerMoeda(texto);
    if (!linha || !atual) return setErro('Escolha o vendedor.');
    if (!valor) return setErro('Informe um valor maior que zero, como 150.000,00.');
    if (valor === atual.valor) return setErro('A meta desse mês já é esse valor.');
    setErro(null);
    setSalvando(true);
    try {
      await gravar(ano, [{ codvend: linha.codvend, mes, valor, anterior: atual.valor }]);
      aoGravar(`Meta de ${linha.nome} em ${nomeMes} de ${ano}: ${moeda(valor)}, gravada no Sankhya.`);
    } catch (err) {
      setErro(apiErrorMessage(err, 'Não foi possível gravar a meta'));
      setSalvando(false);
    }
  }

  return (
    <Dialog open onOpenChange={(a) => (!a && !salvando ? aoFechar() : undefined)}>
      <DialogContent>
        <form onSubmit={enviar} className="grid min-w-0 gap-4" noValidate>
          <DialogHeader>
            <DialogTitle>Nova meta de {ano}</DialogTitle>
            <DialogDescription>Vale só para o mês escolhido. As outras metas continuam como estão.</DialogDescription>
          </DialogHeader>
          <SelecaoBusca
            rotulo="Vendedor"
            opcoes={linhas.map((l) => ({
              valor: l.codvend,
              nome: l.nome,
              detalhe: l.tipo ? TIPOS_VENDEDOR[l.tipo] : undefined,
            }))}
            valor={codvend}
            aoMudar={(v) => {
              setErro(null);
              setCodvend(v);
            }}
            dica="Busque por nome ou código"
          />
          <div className="form-grid">
            <label>
              Mês
              <select value={mes} onChange={(e) => setMes(Number(e.target.value))}>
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
              Meta (R$)
              <input
                inputMode="decimal"
                autoComplete="off"
                placeholder="150.000,00"
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
              />
            </label>
          </div>
          {atual && !atual.editavel ? (
            <p className="muted">A meta de {nomeMes} está dividida em várias linhas no Sankhya. Altere por lá.</p>
          ) : atual && atual.valor > 0 ? (
            <p role="status">
              Já existe meta de <strong>{moeda(atual.valor)}</strong> em {nomeMes}. Ao gravar, ela será trocada.
            </p>
          ) : null}
          {erro ? <p className="error" role="alert">{erro}</p> : null}
          <DialogFooter className="gap-2 sm:space-x-0">
            <button type="button" className="btn" onClick={aoFechar} disabled={salvando}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={salvando || atual?.editavel === false}>
              {salvando ? 'Gravando…' : atual && atual.valor > 0 ? 'Trocar meta' : 'Gravar no Sankhya'}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

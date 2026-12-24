import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

export type OpcaoBusca = {
  valor: number;
  nome: string;
  detalhe?: string;
  /** Outros textos que também encontram a opção (e-mail, usuário...). */
  busca?: string;
};

const MAXIMO = 100;
export const semAcento = (t: string) =>
  t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/**
 * Lista de seleção com busca (combobox). Com `aoDigitar`, o que foi digitado
 * também vale sozinho, como filtro, mesmo sem escolher ninguém da lista.
 */
export function SelecaoBusca({
  rotulo,
  opcoes,
  valor,
  aoMudar,
  texto,
  aoDigitar,
  dica,
  desativado,
  erro,
}: {
  rotulo: string;
  opcoes: OpcaoBusca[];
  valor: number | null;
  aoMudar: (valor: number | null) => void;
  texto?: string;
  aoDigitar?: (texto: string) => void;
  dica?: string;
  desativado?: boolean;
  erro?: string;
}) {
  const id = useId();
  const campo = useRef<HTMLInputElement>(null);
  const lista = useRef<HTMLUListElement>(null);
  const [aberto, setAberto] = useState(false);
  const [rascunho, setRascunho] = useState<string | null>(null);
  const [ativo, setAtivo] = useState(-1);

  const digitado = aoDigitar ? (texto ?? '') : rascunho;
  const escolhida = opcoes.find((o) => o.valor === valor);
  const mostrado = escolhida && !(rascunho !== null && !aoDigitar) ? escolhida.nome : (digitado ?? '');
  const termo = semAcento(escolhida && aoDigitar ? '' : (digitado ?? ''));
  const achadas = opcoes.filter(
    (o) => !termo || semAcento(`${o.valor} ${o.nome} ${o.detalhe ?? ''} ${o.busca ?? ''}`).includes(termo),
  );
  const visiveis = achadas.slice(0, MAXIMO);

  useEffect(() => {
    if (aberto && ativo >= 0) lista.current?.children[ativo]?.scrollIntoView?.({ block: 'nearest' });
  }, [aberto, ativo]);

  function digitar(t: string) {
    setAberto(true);
    // Como filtro, Enter não troca o texto por alguém que ninguém escolheu.
    setAtivo(aoDigitar || !t ? -1 : 0);
    if (aoDigitar) {
      aoDigitar(t);
      if (valor !== null) aoMudar(null);
    } else {
      setRascunho(t);
      if (!t) aoMudar(null);
    }
  }
  function fechar() {
    setAberto(false);
    setAtivo(-1);
    setRascunho(null);
  }
  function escolher(o: OpcaoBusca) {
    aoDigitar?.('');
    aoMudar(o.valor);
    fechar();
  }
  function tecla(e: KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!aberto) {
        setAberto(true);
        setAtivo(visiveis.length ? 0 : -1);
        return;
      }
      if (!visiveis.length) return;
      const passo = e.key === 'ArrowDown' ? 1 : -1;
      setAtivo((a) => (a < 0 && passo < 0 ? visiveis.length - 1 : (a + passo + visiveis.length) % visiveis.length));
    } else if (e.key === 'Enter' && aberto) {
      e.preventDefault();
      if (visiveis[ativo]) escolher(visiveis[ativo]);
      else fechar();
    } else if (e.key === 'Escape' && aberto) {
      e.stopPropagation();
      fechar();
    }
  }

  return (
    <div className="campo-busca">
      <label htmlFor={id}>{rotulo}</label>
      <div className="relative">
        <input
          ref={campo}
          id={id}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={aberto}
          aria-controls={`${id}-lista`}
          aria-activedescendant={aberto && ativo >= 0 ? `${id}-${ativo}` : undefined}
          autoComplete="off"
          className="w-full"
          style={{ paddingRight: 36 }}
          placeholder={dica}
          disabled={desativado}
          value={mostrado}
          onChange={(e) => digitar(e.target.value)}
          onClick={() => setAberto(true)}
          onFocus={(e) => e.target.select()}
          onKeyDown={tecla}
          onBlur={fechar}
        />
        {mostrado && !desativado ? (
          <button
            type="button"
            className="absolute inset-y-0 right-0 grid w-9 place-items-center text-muted-foreground hover:text-foreground"
            aria-label={`Limpar ${rotulo}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              digitar('');
              fechar();
              campo.current?.focus();
            }}
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        ) : null}
        <ul
          ref={lista}
          id={`${id}-lista`}
          role="listbox"
          aria-label={`Opções de ${rotulo}`}
          hidden={!aberto || !visiveis.length}
          className="absolute left-0 top-full z-40 m-0 mt-1 max-h-72 w-full min-w-64 list-none overflow-y-auto rounded-md border bg-card p-1 text-sm text-foreground shadow-lg"
        >
          {aberto
            ? visiveis.map((o, i) => (
                <li
                  key={o.valor}
                  id={`${id}-${i}`}
                  role="option"
                  aria-selected={o.valor === valor}
                  className={cn('cursor-pointer rounded px-2.5 py-2', i === ativo && 'bg-accent')}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseMove={() => setAtivo(i)}
                  onClick={() => escolher(o)}
                >
                  <span className={o.valor === valor ? 'font-semibold' : undefined}>{o.nome}</span>
                  <small className="block text-[13px] text-muted-foreground">
                    Código {o.valor}
                    {o.detalhe ? `, ${o.detalhe}` : ''}
                  </small>
                </li>
              ))
            : null}
        </ul>
        {aberto && !visiveis.length ? (
          <p
            role="status"
            className="absolute left-0 top-full z-40 m-0 mt-1 w-full min-w-64 rounded-md border bg-card px-3 py-2.5 text-sm text-muted-foreground shadow-lg"
          >
            Nenhum resultado.
          </p>
        ) : null}
      </div>
      {achadas.length > MAXIMO && aberto ? (
        <small className="muted">Mostrando {MAXIMO} de {achadas.length}. Digite para achar os outros.</small>
      ) : null}
      {erro ? <small className="error" role="alert">{erro}</small> : null}
    </div>
  );
}

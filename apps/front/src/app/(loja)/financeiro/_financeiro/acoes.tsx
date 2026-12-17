'use client';

import { useState } from 'react';
import { baixarPdf } from '@/lib/baixar-pdf';

const botao =
  'inline-flex h-control-row items-center rounded-pill border border-line-strong bg-card px-3 text-[12px] font-extrabold text-ink-2 transition-colors hover:border-disabled disabled:opacity-60';

/** Baixa um PDF (boleto ou DANFE) e mostra o erro da API embaixo do botão. */
export function BaixarPdf({
  caminho,
  nome,
  rotulo,
  erroPadrao,
}: {
  caminho: string;
  nome: string;
  rotulo: string;
  erroPadrao: string;
}) {
  const [baixando, setBaixando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function baixar() {
    setBaixando(true);
    setErro(null);
    try {
      await baixarPdf(caminho, nome, erroPadrao);
    } catch (e) {
      setErro(e instanceof Error ? e.message : erroPadrao);
    } finally {
      setBaixando(false);
    }
  }

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button type="button" className={botao} onClick={baixar} disabled={baixando}>
        {baixando ? 'Baixando…' : rotulo}
      </button>
      {erro ? <span className="max-w-[240px] text-right text-[11.5px] text-danger">{erro}</span> : null}
    </span>
  );
}

/** Copia a linha digitável do boleto. */
export function CopiarLinha({ linha }: { linha: string }) {
  const [copiado, setCopiado] = useState(false);
  return (
    <button
      type="button"
      className={botao}
      onClick={async () => {
        await navigator.clipboard.writeText(linha.replace(/\s+/g, ''));
        setCopiado(true);
        setTimeout(() => setCopiado(false), 2000);
      }}
    >
      {copiado ? 'Copiado' : 'Copiar linha'}
    </button>
  );
}

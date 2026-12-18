'use client';

import { useState } from 'react';
import { baixarPdf } from '@/lib/baixar-pdf';

/** Botão da tabela (pequeno) ou do cartão no celular (`grande`: largura toda, fácil de tocar). */
function classeBotao(principal?: boolean, grande?: boolean) {
  const tamanho = grande ? 'h-control-sm w-full justify-center px-4 text-[13.5px]' : 'h-control-row px-3 text-[12px]';
  const cor = principal
    ? 'bg-accent text-white shadow-accent-sm hover:brightness-95'
    : 'border border-line-strong bg-card text-ink-2 hover:border-disabled';
  return `inline-flex items-center rounded-pill font-extrabold transition-colors disabled:opacity-60 ${tamanho} ${cor}`;
}

/** Baixa um PDF (boleto ou DANFE) e mostra o erro da API embaixo do botão. */
export function BaixarPdf({
  caminho,
  nome,
  rotulo,
  erroPadrao,
  principal,
  grande,
}: {
  caminho: string;
  nome: string;
  rotulo: string;
  erroPadrao: string;
  principal?: boolean;
  grande?: boolean;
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
    <span className={`inline-flex flex-col gap-1 ${grande ? 'w-full items-stretch' : 'items-end'}`}>
      <button type="button" className={classeBotao(principal, grande)} onClick={baixar} disabled={baixando}>
        {baixando ? 'Baixando…' : rotulo}
      </button>
      {erro ? (
        <span className={`text-[11.5px] text-danger ${grande ? 'text-left' : 'max-w-[240px] text-right'}`}>{erro}</span>
      ) : null}
    </span>
  );
}

/** Copia a linha digitável (o código que o app do banco pede para pagar). */
export function CopiarLinha({ linha, grande }: { linha: string; grande?: boolean }) {
  const [estado, setEstado] = useState<'pronto' | 'copiado' | 'erro'>('pronto');
  return (
    <button
      type="button"
      className={classeBotao(false, grande)}
      title={linha}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(linha.replace(/\s+/g, ''));
          setEstado('copiado');
        } catch {
          // Sem permissão de área de transferência: mostra o código para copiar à mão.
          window.prompt('Copie o código de pagamento:', linha.replace(/\s+/g, ''));
          setEstado('erro');
        }
        setTimeout(() => setEstado('pronto'), 2500);
      }}
    >
      {estado === 'copiado' ? 'Código copiado ✓' : 'Copiar código de pagamento'}
    </button>
  );
}

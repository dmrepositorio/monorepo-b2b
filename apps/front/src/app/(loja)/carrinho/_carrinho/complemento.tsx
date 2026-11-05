'use client';

import { useRef, useState } from 'react';
import { apiClient } from '@/lib/api/client';
import type { PedidoPrincipal } from '@/lib/api/types';
import { deApi } from '@/app/entrar/_entrar/erros';
import { soDigitos } from '@/app/entrar/_entrar/mascaras';
import { botaoSecundario, campo } from '@/app/(loja)/vendedor/_vendedor/ui';

/**
 * Nº do pedido principal (o atual vira complemento dele) e "aguarda
 * complemento" (avisa a logística que ainda vem outro). Um complemento não
 * pode aguardar complemento — a API recusa —, então o checkbox trava com o
 * número preenchido. O número é validado ao sair do campo, não a cada tecla:
 * cada validação consulta o ERP.
 */
export function CamposComplemento({
  codparc,
  principal,
  onPrincipal,
  aguarda,
  onAguarda,
}: {
  codparc: number | null;
  principal: PedidoPrincipal | null;
  /** `invalido` = há número no campo que não passou (ou ainda não passou) na validação. */
  onPrincipal: (principal: PedidoPrincipal | null, invalido: boolean) => void;
  aguarda: boolean;
  onAguarda: (aguarda: boolean) => void;
}) {
  const [texto, setTexto] = useState(principal ? String(principal.nunota) : '');
  const [erro, setErro] = useState<string | null>(null);
  const [validando, setValidando] = useState(false);
  // Último número já conferido: sair do campo e clicar "Validar" logo em
  // seguida não consulta duas vezes.
  const conferido = useRef<string | null>(texto);

  async function validar() {
    const d = soDigitos(texto);
    if (d === conferido.current) return;
    conferido.current = d;
    setErro(null);
    if (!d) return onPrincipal(null, false);
    if (!codparc) {
      setErro('Escolha o cliente antes de informar o pedido principal.');
      return onPrincipal(null, true);
    }
    setValidando(true);
    try {
      const p = await apiClient<PedidoPrincipal>(`/orders/${d}/principal?codparc=${codparc}`);
      onPrincipal(p, false);
    } catch (err) {
      setErro(deApi(err).message || 'Não foi possível validar o pedido principal.');
      onPrincipal(null, true);
    } finally {
      setValidando(false);
    }
  }

  const preenchido = soDigitos(texto) !== '';

  return (
    <div className="grid gap-2">
      <div>
        <label htmlFor="pedido-principal" className="mb-1.5 block text-[12.5px] font-bold text-ink-2">
          Nº do pedido principal (opcional)
        </label>
        <div className="flex gap-2">
          <input
            id="pedido-principal"
            value={texto}
            inputMode="numeric"
            placeholder="Preencha se este pedido é complemento de outro"
            onChange={(e) => {
              const v = soDigitos(e.target.value);
              setTexto(v);
              setErro(null);
              conferido.current = null;
              // Até validar de novo, não há principal — e com número no
              // campo o envio fica travado.
              onPrincipal(null, v !== '');
              if (v && aguarda) onAguarda(false);
            }}
            onBlur={() => void validar()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void validar();
              }
            }}
            className={campo}
          />
          <button
            type="button"
            onClick={() => void validar()}
            disabled={validando || !preenchido}
            className={botaoSecundario}
          >
            {validando ? 'Validando…' : 'Validar'}
          </button>
        </div>
      </div>
      {erro ? (
        <p className="rounded-control bg-danger-soft px-3 py-2 text-[12.5px] font-semibold text-danger">{erro}</p>
      ) : null}
      {principal ? (
        <p className="rounded-control border border-line bg-accent-soft px-3 py-2 text-[12.5px] text-ink-2">
          Complemento do pedido <strong className="text-ink">{principal.nunota}</strong>. Entrega,
          transportadora e forma de pagamento vêm dele.
        </p>
      ) : null}
      <label className="flex items-center gap-2 text-[13px] text-ink-2">
        <input
          type="checkbox"
          checked={aguarda}
          disabled={preenchido}
          onChange={(e) => onAguarda(e.target.checked)}
        />
        <span className={preenchido ? 'text-muted' : undefined}>
          Aguarda complemento
          {preenchido ? ' (não vale para um complemento)' : ''}
        </span>
      </label>
    </div>
  );
}

/**
 * Observação do pedido: vai para a "Observação Pedido" do ERP, que a equipe
 * lê e valida antes de liberar.
 */
export function CampoObservacao({
  valor,
  onChange,
  linhas = 3,
}: {
  valor: string;
  onChange: (valor: string) => void;
  linhas?: number;
}) {
  return (
    <div>
      <label htmlFor="observacao-pedido" className="mb-1.5 block text-[12.5px] font-bold text-ink-2">
        Observação do pedido (opcional)
      </label>
      <textarea
        id="observacao-pedido"
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        rows={linhas}
        maxLength={3900}
        placeholder="Ex.: cliente retira, entregar a partir das 14h, A/C do comprador…"
        className="w-full rounded-control border border-line-strong bg-card px-3.5 py-2.5 text-[14px] text-ink outline-none transition focus:border-accent"
      />
    </div>
  );
}

/** Endereço herdado do principal, como a tela mostra no lugar da escolha. */
export function enderecoDoPrincipal(p: PedidoPrincipal): string {
  if (p.codcontato_entrega == null) return 'Endereço do cadastro';
  return [p.endereco_entrega, p.cidade_entrega].filter(Boolean).join(' · ') || 'Endereço salvo';
}

'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { CircleNotch, MagnifyingGlass, X } from '@phosphor-icons/react';
import { campo } from './ui';

/**
 * Campo que busca enquanto digita: atualiza a query string (`param`) depois
 * de uma pausa, e a página server-side refaz a consulta. Volta para a
 * primeira página a cada termo novo.
 */
export function BuscaViva({ param, placeholder }: { param: string; placeholder: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const atual = params.get(param) ?? '';
  const [valor, setValor] = useState(atual);
  const [pendente, iniciar] = useTransition();
  const primeira = useRef(true);

  useEffect(() => {
    setValor(atual);
  }, [atual]);

  useEffect(() => {
    if (primeira.current) {
      primeira.current = false;
      return;
    }
    const termo = valor.trim();
    // Uma letra só traria a base inteira; espera a segunda (código numérico de 1 dígito passa).
    if (termo.length === 1 && !/^\d$/.test(termo)) return;
    const t = setTimeout(() => {
      if (termo === atual) return;
      const qs = new URLSearchParams(params.toString());
      if (termo) qs.set(param, termo);
      else qs.delete(param);
      qs.delete('pagina');
      const s = qs.toString();
      iniciar(() => router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false }));
    }, 400);
    return () => clearTimeout(t);
  }, [valor]);

  return (
    <div className="relative mb-4">
      <MagnifyingGlass
        size={18}
        className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
      />
      <input
        value={valor}
        onChange={(e) => setValor(e.target.value)}
        placeholder={placeholder}
        className={`${campo} pl-10 pr-10`}
        autoComplete="off"
      />
      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-muted">
        {pendente ? (
          <CircleNotch size={18} className="animate-spin" />
        ) : valor ? (
          <button type="button" aria-label="Limpar busca" onClick={() => setValor('')}>
            <X size={16} />
          </button>
        ) : null}
      </span>
    </div>
  );
}

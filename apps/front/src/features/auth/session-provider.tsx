'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { UsuarioSessao } from '@/lib/api/types';

const LS_OCULTAR = 'b2b-ocultar-precos';

export type SessionContextValue = {
  sessao: UsuarioSessao | null;
  logado: boolean;
  ocultarPrecos: boolean;
  setOcultarPrecos: (valor: boolean) => void;
  toggleOcultarPrecos: () => void;
};

const SessionContext = createContext<SessionContextValue | null>(null);

type Props = {
  initialSessao: UsuarioSessao | null;
  children: ReactNode;
};

export function SessionProvider({ initialSessao, children }: Props) {
  const [ocultarPrecos, setOcultarPrecosState] = useState(false);

  useEffect(() => {
    try {
      setOcultarPrecosState(localStorage.getItem(LS_OCULTAR) === '1');
    } catch {
      // localStorage indisponível (SSR, iframe restrito) — fica visível.
    }
  }, []);

  const setOcultarPrecos = useCallback((valor: boolean) => {
    setOcultarPrecosState(valor);
    try {
      localStorage.setItem(LS_OCULTAR, valor ? '1' : '0');
    } catch {
      // preferência visual; perder ela não quebra a tela.
    }
  }, []);

  const toggleOcultarPrecos = useCallback(() => {
    setOcultarPrecos(!ocultarPrecos);
  }, [ocultarPrecos, setOcultarPrecos]);

  const value = useMemo<SessionContextValue>(
    () => ({
      sessao: initialSessao,
      logado: !!initialSessao,
      ocultarPrecos,
      setOcultarPrecos,
      toggleOcultarPrecos,
    }),
    [initialSessao, ocultarPrecos, setOcultarPrecos, toggleOcultarPrecos],
  );

  return (
    <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
  );
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error('useSession deve ser usado dentro de SessionProvider');
  }
  return ctx;
}

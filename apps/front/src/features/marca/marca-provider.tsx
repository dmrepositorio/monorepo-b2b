'use client';

import { createContext, useContext, type ReactNode } from 'react';

/**
 * Logo configurado no painel, disponível para os componentes de cliente.
 *
 * Vem do layout raiz (servidor) em vez de cada componente buscar: o logo é o
 * mesmo em toda página, e uma chamada por componente multiplicaria idas à API
 * para um dado que não muda dentro da navegação.
 */
const MarcaContext = createContext<{ logoUrl: string | null }>({ logoUrl: null });

export function MarcaProvider({
  logoUrl,
  children,
}: {
  logoUrl: string | null;
  children: ReactNode;
}) {
  return (
    <MarcaContext.Provider value={{ logoUrl }}>{children}</MarcaContext.Provider>
  );
}

export function useMarca() {
  return useContext(MarcaContext);
}

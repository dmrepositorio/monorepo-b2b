'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { MARCA_PADRAO } from '@/lib/api/marca-padrao';

/**
 * Logo e nome configurados no painel, disponíveis para os componentes de
 * cliente.
 *
 * Vem do layout raiz (servidor) em vez de cada componente buscar: o logo é o
 * mesmo em toda página, e uma chamada por componente multiplicaria idas à API
 * para um dado que não muda dentro da navegação.
 */
type MarcaCliente = { logoUrl: string | null; nome: string; propria: boolean };

const MarcaContext = createContext<MarcaCliente>({
  logoUrl: null,
  nome: MARCA_PADRAO.nome,
  propria: false,
});

export function MarcaProvider({
  logoUrl,
  nome = MARCA_PADRAO.nome,
  propria = false,
  children,
}: {
  logoUrl: string | null;
  nome?: string;
  propria?: boolean;
  children: ReactNode;
}) {
  return (
    <MarcaContext.Provider value={{ logoUrl, nome, propria }}>{children}</MarcaContext.Provider>
  );
}

export function useMarca() {
  return useContext(MarcaContext);
}

import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getSettings, http } from './api';

/** Nome quando o painel não configurou a marca (a instância original). */
export const NOME_PADRAO = 'Social Distribuidora';

/**
 * Nome e logo da instância, das Configurações → Marca. A rota é pública
 * (só a X-API-KEY), então vale também na tela de login.
 */
export function useMarcaPainel() {
  const settings = useQuery({ queryKey: ['settings'], queryFn: getSettings });
  const base = (http.defaults.baseURL ?? '').replace(/\/$/, '');
  const logo = settings.data?.logo ?? null;
  const cor = settings.data?.marca?.cor_primaria ?? null;
  // A cor principal entra como variável no <html>; o Tailwind lê dela.
  useEffect(() => {
    aplicarCorMarca(cor);
  }, [cor]);
  return {
    carregando: settings.isLoading,
    nome: settings.data?.marca?.nome || NOME_PADRAO,
    /** Logo para fundo claro; nulo = o desenho padrão. */
    logoUrl: logo ? `${base}/settings/logo?v=${logo.versao}` : null,
  };
}

/** `#RRGGBB` → variável `--marca-primaria` ("R G B"); nulo volta ao padrão. */
export function aplicarCorMarca(hex: string | null) {
  const raiz = document.documentElement.style;
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) {
    raiz.removeProperty('--marca-primaria');
    return;
  }
  const n = Number.parseInt(hex.slice(1), 16);
  raiz.setProperty('--marca-primaria', `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`);
}

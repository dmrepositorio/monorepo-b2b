'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { apiClient } from '@/lib/api/client';
import type { UsuarioSessao } from '@/lib/api/types';
import type { SessaoPublica } from './session-publica';

const LS_OCULTAR = 'b2b-ocultar-precos';

export type SessionContextValue = {
  sessao: SessaoPublica | null;
  logado: boolean;
  ocultarPrecos: boolean;
  setOcultarPrecos: (valor: boolean) => void;
  toggleOcultarPrecos: () => void;
  /**
   * Busca sob demanda os dados completos da sessão (`GET /api/gateway/sessao`)
   * para telas/ações que precisam de `codparc`, `codvend`, `codemp`, `email`,
   * `cgc_cpf` ou `situacao` sem embutir esses campos no HTML inicial.
   */
  carregarSessaoDetalhe: (opcoes?: { forcar?: boolean }) => Promise<UsuarioSessao>;
  /** Limpa o cache em memória (ex.: após trocar o cliente em atendimento ou e-mail). */
  invalidarSessaoDetalhe: () => void;
};

const SessionContext = createContext<SessionContextValue | null>(null);

type Props = {
  initialSessao: SessaoPublica | null;
  children: ReactNode;
};

type CacheDetalhe = {
  inicial: SessaoPublica | null;
  dados: UsuarioSessao | null;
  promessa: Promise<UsuarioSessao> | null;
};

export function SessionProvider({ initialSessao, children }: Props) {
  const [ocultarPrecos, setOcultarPrecosState] = useState(false);
  const cacheRef = useRef<CacheDetalhe>({
    inicial: initialSessao,
    dados: null,
    promessa: null,
  });

  // Quando o servidor reenvia `initialSessao` (ex.: `router.refresh()` após
  // login, logout ou troca de cliente em atendimento), descarta o detalhe em
  // memória para nunca servir dados do atendimento anterior.
  if (cacheRef.current.inicial !== initialSessao) {
    cacheRef.current = {
      inicial: initialSessao,
      dados: null,
      promessa: null,
    };
  }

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

  const invalidarSessaoDetalhe = useCallback(() => {
    cacheRef.current.dados = null;
    cacheRef.current.promessa = null;
  }, []);

  const carregarSessaoDetalhe = useCallback(
    async (opcoes?: { forcar?: boolean }): Promise<UsuarioSessao> => {
      if (!initialSessao) {
        throw new Error('Sessão não autenticada.');
      }

      const cache = cacheRef.current;
      if (!opcoes?.forcar && cache.dados) {
        return cache.dados;
      }
      if (!opcoes?.forcar && cache.promessa) {
        return cache.promessa;
      }

      const inicialAtual = initialSessao;
      const promessa = apiClient<UsuarioSessao | Record<string, never>>('/gateway/sessao')
        .then((dados) => {
          if (!dados || !('nomeusu' in dados)) {
            throw new Error('Não foi possível carregar os dados da sessão.');
          }
          const completo = dados as UsuarioSessao;
          if (cacheRef.current.inicial === inicialAtual) {
            cacheRef.current.dados = completo;
            cacheRef.current.promessa = null;
          }
          return completo;
        })
        .catch((err) => {
          if (cacheRef.current.inicial === inicialAtual) {
            cacheRef.current.promessa = null;
          }
          throw err;
        });

      cache.promessa = promessa;
      return promessa;
    },
    [initialSessao],
  );

  const value = useMemo<SessionContextValue>(
    () => ({
      sessao: initialSessao,
      logado: !!initialSessao,
      ocultarPrecos,
      setOcultarPrecos,
      toggleOcultarPrecos,
      carregarSessaoDetalhe,
      invalidarSessaoDetalhe,
    }),
    [
      initialSessao,
      ocultarPrecos,
      setOcultarPrecos,
      toggleOcultarPrecos,
      carregarSessaoDetalhe,
      invalidarSessaoDetalhe,
    ],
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

/**
 * Carrega os dados completos da sessão sob demanda na API autenticada.
 * Falha de rede sempre devolve `erro` explícito (nunca vira estado vazio silencioso).
 */
export function useSessionDetalhe(ativo = true): {
  detalhe: UsuarioSessao | null;
  carregando: boolean;
  erro: string | null;
  recarregar: () => void;
} {
  const { sessao, logado, carregarSessaoDetalhe } = useSession();
  const [detalhe, setDetalhe] = useState<UsuarioSessao | null>(null);
  const [carregando, setCarregando] = useState(Boolean(ativo && logado));
  const [erro, setErro] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);

  const recarregar = useCallback(() => {
    setTentativa((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!ativo || !logado) {
      setDetalhe(null);
      setCarregando(false);
      setErro(null);
      return;
    }

    let cancelado = false;
    setCarregando(true);
    setErro(null);

    carregarSessaoDetalhe({ forcar: tentativa > 0 })
      .then((dados) => {
        if (cancelado) return;
        setDetalhe(dados);
      })
      .catch((err) => {
        if (cancelado) return;
        setDetalhe(null);
        setErro(
          err instanceof Error && err.message
            ? err.message
            : 'Não foi possível carregar os dados da sessão.',
        );
      })
      .finally(() => {
        if (!cancelado) setCarregando(false);
      });

    return () => {
      cancelado = true;
    };
  }, [ativo, logado, sessao, carregarSessaoDetalhe, tentativa]);

  return { detalhe, carregando, erro, recarregar };
}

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
  /** Indica que o detalhe em memória foi invalidado e aguarda recarga da sessão. */
  detalheInvalidado: boolean;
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
  const [invalidadaPara, setInvalidadaPara] = useState<SessaoPublica | null>(null);
  const versaoRef = useRef(0);
  const cacheRef = useRef<CacheDetalhe>({
    inicial: initialSessao,
    dados: null,
    promessa: null,
  });

  // Quando o servidor reenvia `initialSessao` (ex.: `router.refresh()` após
  // login, logout ou troca de cliente em atendimento), descarta o detalhe em
  // memória para nunca servir dados do atendimento anterior.
  if (cacheRef.current.inicial !== initialSessao) {
    versaoRef.current += 1;
    cacheRef.current = {
      inicial: initialSessao,
      dados: null,
      promessa: null,
    };
  }

  useEffect(() => {
    setInvalidadaPara((atual) => (atual && atual !== initialSessao ? null : atual));
  }, [initialSessao]);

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
    versaoRef.current += 1;
    cacheRef.current.dados = null;
    cacheRef.current.promessa = null;
    setInvalidadaPara(cacheRef.current.inicial);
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
      const versaoAtual = versaoRef.current;
      const promessa = apiClient<UsuarioSessao | Record<string, never>>('/gateway/sessao')
        .then((dados) => {
          if (!dados || !('nomeusu' in dados)) {
            throw new Error('Não foi possível carregar os dados da sessão.');
          }
          const completo = dados as UsuarioSessao;
          if (
            cacheRef.current.inicial === inicialAtual &&
            versaoRef.current === versaoAtual
          ) {
            cacheRef.current.dados = completo;
            cacheRef.current.promessa = null;
            setInvalidadaPara((atual) => (atual === inicialAtual ? null : atual));
          }
          return completo;
        })
        .catch((err) => {
          if (
            cacheRef.current.inicial === inicialAtual &&
            versaoRef.current === versaoAtual
          ) {
            cacheRef.current.promessa = null;
          }
          throw err;
        });

      cache.promessa = promessa;
      return promessa;
    },
    [initialSessao],
  );

  const detalheInvalidado =
    invalidadaPara !== null && invalidadaPara === initialSessao;

  const value = useMemo<SessionContextValue>(
    () => ({
      sessao: initialSessao,
      logado: !!initialSessao,
      ocultarPrecos,
      setOcultarPrecos,
      toggleOcultarPrecos,
      carregarSessaoDetalhe,
      detalheInvalidado,
      invalidarSessaoDetalhe,
    }),
    [
      initialSessao,
      ocultarPrecos,
      setOcultarPrecos,
      toggleOcultarPrecos,
      carregarSessaoDetalhe,
      detalheInvalidado,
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
  const { sessao, logado, detalheInvalidado, carregarSessaoDetalhe } = useSession();
  const [estado, setEstado] = useState<{
    sessao: SessaoPublica | null;
    detalhe: UsuarioSessao | null;
    erro: string | null;
  }>({
    sessao: null,
    detalhe: null,
    erro: null,
  });
  const [carregandoEfeito, setCarregandoEfeito] = useState(Boolean(ativo && logado));
  const [tentativa, setTentativa] = useState(0);

  const recarregar = useCallback(() => {
    setTentativa((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!ativo || !logado) {
      setEstado({ sessao: null, detalhe: null, erro: null });
      setCarregandoEfeito(false);
      return;
    }

    let cancelado = false;
    setCarregandoEfeito(true);
    setEstado((atual) => (atual.erro ? { ...atual, erro: null } : atual));

    carregarSessaoDetalhe({ forcar: tentativa > 0 })
      .then((dados) => {
        if (cancelado) return;
        setEstado({ sessao, detalhe: dados, erro: null });
      })
      .catch((err) => {
        if (cancelado) return;
        setEstado({
          sessao,
          detalhe: null,
          erro:
            err instanceof Error && err.message
              ? err.message
              : 'Não foi possível carregar os dados da sessão.',
        });
      })
      .finally(() => {
        if (!cancelado) setCarregandoEfeito(false);
      });

    return () => {
      cancelado = true;
    };
  }, [ativo, logado, sessao, carregarSessaoDetalhe, tentativa]);

  const aguardandoNovaSessao = Boolean(ativo && logado && estado.sessao !== sessao);
  const carregando =
    Boolean(ativo && logado) &&
    (carregandoEfeito || detalheInvalidado || aguardandoNovaSessao);

  return {
    detalhe: estado.detalhe,
    carregando,
    erro: estado.erro,
    recarregar,
  };
}

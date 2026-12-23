import { useEffect } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { RouterProvider } from 'react-router-dom';
import { router } from '../router';
import { getSettings, http } from '../lib/api';
import { Dialogos } from '../components/ui/dialogos';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

/**
 * Favicon das Configurações na aba do navegador. Mesma query `settings` da
 * tela de upload: trocar lá invalida aqui e o `?v=` força o ícone novo.
 * Sem favicon enviado, fica o padrão do navegador.
 */
function Favicon() {
  const settings = useQuery({ queryKey: ['settings'], queryFn: getSettings });
  const versao = settings.data?.favicon?.versao;

  useEffect(() => {
    document.querySelector('link[rel="icon"]')?.remove();
    if (!versao) return;
    const base = (http.defaults.baseURL ?? '').replace(/\/$/, '');
    const link = document.createElement('link');
    link.rel = 'icon';
    link.href = `${base}/settings/favicon?v=${versao}`;
    document.head.appendChild(link);
  }, [versao]);

  return null;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Favicon />
      <RouterProvider router={router} />
      <Dialogos />
    </QueryClientProvider>
  );
}

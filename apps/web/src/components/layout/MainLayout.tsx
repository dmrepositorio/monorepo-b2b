import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { getSettings, getUsoGeocoding, http } from '../../lib/api';
import { NOME_PADRAO, useMarcaPainel } from '../../lib/marca';
import { useAuthStore } from '../../store/auth.store';
import { aplicarTema, temaAtual, type Tema } from '../../lib/tema';
import { MENU_PAINEL, podeVer, recursoLigado } from '../../lib/menu';
import { ChevronRight, LogOut, Moon, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * Casca do painel no estilo shadcn/ui (#34): barra lateral com o logo, a
 * navegação e o perfil embaixo; barra superior com o caminho da tela e a
 * troca de tema claro/escuro.
 */
export function MainLayout() {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [tema, setTema] = useState<Tema>(temaAtual);
  const settings = useQuery({ queryKey: ['settings'], queryFn: getSettings });
  const links = MENU_PAINEL.filter(
    (l) => podeVer(user, l.permissao) && recursoLigado(settings.data?.recursos, l.recurso),
  );
  useMarcaPainel(); // aplica a cor da marca no tema

  const atual = links.find((l) => (l.end ? pathname === l.to : pathname.startsWith(l.to)));

  function trocarTema() {
    const proximo: Tema = tema === 'dark' ? 'light' : 'dark';
    aplicarTema(proximo);
    setTema(proximo);
  }

  return (
    <div className="grid min-h-screen bg-background text-foreground md:grid-cols-[256px_minmax(0,1fr)]">
      <aside className="flex flex-col border-b bg-[var(--sidebar)] text-[var(--sidebar-text)] md:sticky md:top-0 md:h-screen md:overflow-y-auto md:border-b-0 md:border-r">
        <NavLink
          className="flex min-h-[56px] items-center gap-2.5 px-5 pt-4 pb-3 text-[15px] font-semibold tracking-tight text-[var(--sidebar-strong)] no-underline"
          to="/painel"
          aria-label="Início"
        >
          <MarcaLateral tema={tema} />
        </NavLink>

        <p className="px-5 pb-1 pt-3 text-xs font-medium text-muted-foreground">Painel</p>
        <nav className="flex flex-1 flex-col gap-0.5 px-3">
          {links.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              end={l.end}
              className={({ isActive }) =>
                cn(
                  'flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm no-underline transition-colors',
                  isActive
                    ? 'bg-[var(--sidebar-hover)] font-medium text-[var(--sidebar-strong)]'
                    : 'text-[var(--sidebar-text)] hover:bg-[var(--sidebar-hover)] hover:text-[var(--sidebar-strong)]',
                )
              }
            >
              <l.icone className="size-4 shrink-0" aria-hidden />
              {l.label}
            </NavLink>
          ))}
        </nav>

        <div className="m-3 flex items-center gap-2.5 rounded-lg border bg-card p-2.5">
          <span
            className="inline-flex size-8 flex-none items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground"
            aria-hidden
          >
            {iniciais(user?.nome)}
          </span>
          <div className="grid min-w-0 leading-tight">
            <strong className="truncate text-sm font-medium text-foreground">{user?.nome}</strong>
            <span className="truncate text-xs text-muted-foreground">{user?.email}</span>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="ml-auto size-8 flex-none"
            aria-label="Sair"
            title="Sair"
            onClick={() => {
              logout();
              navigate('/login');
            }}
          >
            <LogOut />
          </Button>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b bg-background/90 px-6 backdrop-blur">
          <nav aria-label="Caminho" className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">B2B Admin</span>
            <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
            <strong className="font-medium">{atual?.label ?? 'Painel'}</strong>
          </nav>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={tema === 'dark' ? 'Usar tema claro' : 'Usar tema escuro'}
            title={tema === 'dark' ? 'Tema claro' : 'Tema escuro'}
            onClick={trocarTema}
          >
            {tema === 'dark' ? <Sun /> : <Moon />}
          </Button>
        </header>
        <main className="mx-auto w-full max-w-[1400px] p-4 md:p-8">
          <AvisoCotaGeocoding />
          <Outlet />
        </main>
      </div>
    </div>
  );
}

/**
 * Aviso de cota do Google Geocoding (coordenada do cliente no check-in).
 * Aparece a partir de 80% das consultas grátis do mês; acima de 100% o
 * Google passa a cobrar, mas o check-in continua funcionando.
 */
function AvisoCotaGeocoding() {
  const { data } = useQuery({
    queryKey: ['uso-geocoding'],
    queryFn: getUsoGeocoding,
    refetchInterval: 10 * 60_000,
  });

  if (!data?.configurado || data.percentual < 80) return null;

  const fmt = (n: number) => n.toLocaleString('pt-BR');
  const estourou = data.usadas >= data.cota;

  return (
    <div className={`aviso-cota ${estourou ? 'aviso-cota-estourou' : ''}`} role="alert">
      <strong>
        {estourou ? 'Cota grátis do Google esgotada' : 'Cota grátis do Google quase no fim'}
      </strong>{' '}
      — {fmt(data.usadas)} de {fmt(data.cota)} consultas de endereço em {data.mes} (
      {fmt(data.percentual)}%).{' '}
      {estourou
        ? 'Cada check-in de cliente sem coordenada agora gera cobrança no Google Cloud até o dia 1º.'
        : 'Passando do limite, o Google começa a cobrar até o dia 1º.'}
    </div>
  );
}

/**
 * O logo da marca. A barra lateral segue o tema: no claro vale o logo do
 * cabeçalho (feito para fundo claro); no escuro, o do rodapé. Sem nenhum, a
 * inicial do nome.
 */
function MarcaLateral({ tema }: { tema: Tema }) {
  const settings = useQuery({ queryKey: ['settings'], queryFn: getSettings });
  const base = (http.defaults.baseURL ?? '').replace(/\/$/, '');
  const d = settings.data;
  const nome = d?.marca?.nome || NOME_PADRAO;
  const [arquivo, slug] =
    tema === 'dark'
      ? [d?.logo_rodape_efetivo ?? null, d?.logo_rodape ? 'logo-rodape' : 'logo']
      : [d?.logo ?? d?.logo_rodape ?? null, d?.logo ? 'logo' : 'logo-rodape'];

  if (!arquivo) {
    return (
      <>
        <span className="inline-flex size-8 items-center justify-center rounded-lg bg-primary text-sm font-semibold text-primary-foreground">
          {nome.charAt(0).toUpperCase()}
        </span>
        B2B Admin
      </>
    );
  }
  return (
    <img
      className="block max-h-[44px] max-w-[180px] object-contain"
      src={`${base}/settings/${slug}?v=${arquivo.versao}`}
      alt={nome}
    />
  );
}

function iniciais(nome?: string | null): string {
  const partes = (nome ?? '').trim().split(/\s+/).filter(Boolean);
  return ((partes[0]?.[0] ?? '') + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase() || '?';
}

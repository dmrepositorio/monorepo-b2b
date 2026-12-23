import { Suspense, useEffect, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { getSettings, getUsoGeocoding, http } from '../../lib/api';
import { NOME_PADRAO, useMarcaPainel, useTituloAba } from '../../lib/marca';
import { useAuthStore } from '../../store/auth.store';
import { aplicarTema, temaAtual, type Tema } from '../../lib/tema';
import { MENU_PAINEL, podeVer, recursoLigado } from '../../lib/menu';
import { ChevronRight, LogOut, Menu, Moon, Sun, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * Casca do painel no estilo shadcn/ui (#34): barra lateral com o logo, a
 * navegação e o perfil embaixo; barra superior com o caminho da tela e a
 * troca de tema claro/escuro.
 */
export function MainLayout() {
  const user = useAuthStore((s) => s.user);
  const { pathname } = useLocation();
  const [tema, setTema] = useState<Tema>(temaAtual);
  const settings = useQuery({ queryKey: ['settings'], queryFn: getSettings });
  const links = MENU_PAINEL.filter(
    (l) => podeVer(user, l.permissao) && recursoLigado(settings.data?.recursos, l.recurso),
  );
  useMarcaPainel(); // aplica a cor da marca no tema

  const atual = links.find((l) => (l.end ? pathname === l.to : pathname.startsWith(l.to)));
  useTituloAba(atual?.label ?? 'Painel');

  function trocarTema() {
    const proximo: Tema = tema === 'dark' ? 'light' : 'dark';
    aplicarTema(proximo);
    setTema(proximo);
  }

  return (
    <div className="grid min-h-screen bg-background text-foreground md:grid-cols-[256px_minmax(0,1fr)]">
      <aside className="hidden flex-col border-r bg-[var(--sidebar)] text-[var(--sidebar-text)] md:sticky md:top-0 md:flex md:h-screen md:overflow-y-auto">
        <Navegacao tema={tema} links={links} />
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b bg-background/90 px-4 md:px-6 backdrop-blur">
          <div className="flex min-w-0 items-center gap-2">
            <MenuCelular tema={tema} links={links} />
            <nav aria-label="Caminho" className="flex min-w-0 items-center gap-2 text-sm">
              <span className="text-muted-foreground">B2B Admin</span>
              <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
              <strong className="font-medium">{atual?.label ?? 'Painel'}</strong>
            </nav>
          </div>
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
          <Suspense fallback={<p className="muted">Carregando…</p>}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}

type Links = typeof MENU_PAINEL;

/** Logo, telas e perfil: na barra lateral e, no celular, na gaveta. */
function Navegacao({ tema, links, aoNavegar }: { tema: Tema; links: Links; aoNavegar?: () => void }) {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const navigate = useNavigate();
  return (
    <>
        <NavLink
          className="flex min-h-[56px] items-center gap-2.5 px-5 pt-4 pb-3 text-[15px] font-semibold tracking-tight text-[var(--sidebar-strong)] no-underline"
          to="/painel"
          aria-label="Início"
          onClick={aoNavegar}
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
              onClick={aoNavegar}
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
    </>
  );
}

/** Abaixo de 768 px a navegação fica atrás de um botão, em gaveta. */
function MenuCelular({ tema, links }: { tema: Tema; links: Links }) {
  const [aberto, setAberto] = useState(false);

  // Girar o tablet com a gaveta aberta mostraria os dois menus.
  useEffect(() => {
    const largo = window.matchMedia('(min-width: 768px)');
    const fechar = () => largo.matches && setAberto(false);
    largo.addEventListener('change', fechar);
    return () => largo.removeEventListener('change', fechar);
  }, []);

  return (
    <DialogPrimitive.Root open={aberto} onOpenChange={setAberto}>
      <DialogPrimitive.Trigger asChild>
        <Button type="button" variant="ghost" size="icon" className="size-11 md:hidden" aria-label="Abrir menu">
          <Menu />
        </Button>
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-black/60 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 motion-reduce:animate-none" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-y-0 left-0 z-50 flex w-[min(288px,85vw)] flex-col overflow-y-auto border-r bg-[var(--sidebar)] text-[var(--sidebar-text)] shadow-lg duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left motion-reduce:animate-none"
        >
          <DialogPrimitive.Title className="sr-only">Menu</DialogPrimitive.Title>
          <Navegacao tema={tema} links={links} aoNavegar={() => setAberto(false)} />
          <DialogPrimitive.Close asChild>
            <Button type="button" variant="ghost" size="icon" className="absolute right-2 top-2 size-11" aria-label="Fechar menu">
              <X />
            </Button>
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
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

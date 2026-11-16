import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { getSettings, getUsoGeocoding, http } from '../../lib/api';
import { useAuthStore } from '../../store/auth.store';
import { aplicarTema, temaAtual, type Tema } from '../../lib/tema';

const links = [
  { to: '/painel', label: 'Início', icone: '⌂', end: true },
  { to: '/usuarios', label: 'Usuários', icone: '◎' },
  { to: '/checkins', label: 'Check-ins', icone: '⌖' },
  { to: '/fichas', label: 'Fichas de visita', icone: '▤' },
  { to: '/banners', label: 'Banners', icone: '▣' },
  { to: '/mailing', label: 'Mailing', icone: '✉' },
  { to: '/paginas', label: 'Páginas', icone: '▧' },
  { to: '/exclusao-dados', label: 'Exclusão de dados', icone: '⊘' },
  { to: '/configuracoes', label: 'Configurações', icone: '⚙' },
];

/**
 * Casca do painel no formato do 00board: barra lateral escura com o logo no
 * topo, a navegação e o perfil embaixo; barra superior com o caminho da tela
 * e a troca de tema claro/escuro.
 */
export function MainLayout() {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [tema, setTema] = useState<Tema>(temaAtual);

  const atual = links.find((l) => (l.end ? pathname === l.to : pathname.startsWith(l.to)));

  function trocarTema() {
    const proximo: Tema = tema === 'dark' ? 'light' : 'dark';
    aplicarTema(proximo);
    setTema(proximo);
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <NavLink className="logo" to="/painel" aria-label="Início">
          <MarcaLateral />
        </NavLink>

        <p className="sidebar-label">Painel</p>
        <nav className="side-nav">
          {links.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.end}>
              <span className="side-nav-icone" aria-hidden>
                {l.icone}
              </span>
              {l.label}
            </NavLink>
          ))}
        </nav>

        <div className="profile">
          <span className="avatar" aria-hidden>
            {iniciais(user?.nome)}
          </span>
          <div className="profile-info">
            <strong>{user?.nome}</strong>
            <span>{user?.email}</span>
          </div>
          <button
            type="button"
            aria-label="Sair"
            title="Sair"
            onClick={() => {
              logout();
              navigate('/login');
            }}
          >
            ↪
          </button>
        </div>
      </aside>

      <div className="app-main">
        <header className="topbar">
          <div className="breadcrumbs">
            <span>B2B Admin</span>
            <b>/</b>
            <strong>{atual?.label ?? 'Painel'}</strong>
          </div>
          <div className="top-actions">
            <button
              type="button"
              className="icon-button"
              aria-label={tema === 'dark' ? 'Usar tema claro' : 'Usar tema escuro'}
              title={tema === 'dark' ? 'Tema claro' : 'Tema escuro'}
              onClick={trocarTema}
            >
              {tema === 'dark' ? '☀' : '◐'}
            </button>
          </div>
        </header>
        <main className="main">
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
 * O logo das Configurações. A barra é escura, então vale o do rodapé (feito
 * para fundo escuro) e, sem ele, o do cabeçalho. Sem nenhum, a inicial.
 */
function MarcaLateral() {
  const settings = useQuery({ queryKey: ['settings'], queryFn: getSettings });
  const base = (http.defaults.baseURL ?? '').replace(/\/$/, '');
  const arquivo = settings.data?.logo_rodape_efetivo ?? null;
  const slug = settings.data?.logo_rodape ? 'logo-rodape' : 'logo';

  if (!arquivo) {
    return (
      <>
        <span className="logo-inicial">S</span>B2B Admin
      </>
    );
  }
  return (
    <img className="logo-imagem" src={`${base}/settings/${slug}?v=${arquivo.versao}`} alt="Social Distribuidora" />
  );
}

function iniciais(nome?: string | null): string {
  const partes = (nome ?? '').trim().split(/\s+/).filter(Boolean);
  return ((partes[0]?.[0] ?? '') + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase() || '?';
}

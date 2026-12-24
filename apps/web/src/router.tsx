import { lazy } from 'react';
import { createBrowserRouter, Navigate } from 'react-router-dom';
import { AuthGuard, LoginPublicGate } from './components/layout/AuthGuard';
import { ErroTela } from './components/layout/ErroTela';
import { MainLayout } from './components/layout/MainLayout';
import { ExigePermissao } from './components/layout/ExigePermissao';
import LoginPage from './pages/auth/LoginPage';
import { SO_ADMIN } from './lib/menu';
import SignUpPage from './pages/auth/SignUpPage';

// Cada tela só é baixada quando aberta; a espera fica no MainLayout.
const DashboardPage = lazy(() => import('./pages/dashboard/DashboardPage'));
const UsersPage = lazy(() => import('./pages/users/UsersPage'));
const UserNewPage = lazy(() => import('./pages/users/UserNewPage'));
const UserDetailPage = lazy(() => import('./pages/users/UserDetailPage'));
const VendedoresPage = lazy(() => import('./pages/vendedores/VendedoresPage'));
const CheckinsPage = lazy(() => import('./pages/checkins/CheckinsPage'));
const CheckoutsPage = lazy(() => import('./pages/checkouts/CheckoutsPage'));
const FichasPage = lazy(() => import('./pages/fichas/FichasPage'));
const BannersPage = lazy(() => import('./pages/banners/BannersPage'));
const MailingPage = lazy(() => import('./pages/mailing/MailingPage'));
const SettingsPage = lazy(() => import('./pages/settings/SettingsPage'));
const LicencaPage = lazy(() => import('./pages/licenca/LicencaPage'));
const ExclusaoDadosPage = lazy(() => import('./pages/exclusao/ExclusaoDadosPage'));
const PaginasPage = lazy(() => import('./pages/paginas/PaginasPage'));
const PaginaEditorPage = lazy(() => import('./pages/paginas/PaginaEditorPage'));
const FretePage = lazy(() => import('./pages/frete/FretePage'));
const MetasPage = lazy(() => import('./pages/metas/MetasPage'));
const CatalogoErpPage = lazy(() => import('./pages/catalogo-erp/CatalogoErpPage'));

// Tipo explícito: o inferido aponta para dentro do .pnpm e o tsc recusa (TS2742).
export const router: ReturnType<typeof createBrowserRouter> = createBrowserRouter([
  {
    element: <LoginPublicGate />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/cadastro', element: <SignUpPage /> },
    ],
  },
  {
    element: <AuthGuard />,
    children: [
      {
        element: <MainLayout />,
        children: [
          {
            errorElement: <ErroTela />,
            children: [
              { index: true, element: <Navigate to="/painel" replace /> },
              { path: 'painel', element: <DashboardPage /> },
              {
                path: 'usuarios',
                element: (
                  <ExigePermissao permissao="admin.usuarios.ver">
                    <UsersPage />
                  </ExigePermissao>
                ),
              },
              {
                path: 'usuarios/novo',
                element: (
                  <ExigePermissao permissao="admin.usuarios.ver">
                    <UserNewPage />
                  </ExigePermissao>
                ),
              },
              {
                path: 'usuarios/:id',
                element: (
                  <ExigePermissao permissao="admin.usuarios.ver">
                    <UserDetailPage />
                  </ExigePermissao>
                ),
              },
              {
                path: 'vendedores',
                element: (
                  <ExigePermissao permissao="admin.usuarios.ver">
                    <VendedoresPage />
                  </ExigePermissao>
                ),
              },
              {
                path: 'metas',
                element: (
                  <ExigePermissao permissao="admin.usuarios.ver">
                    <MetasPage />
                  </ExigePermissao>
                ),
              },
              {
                path: 'checkins',
                element: (
                  <ExigePermissao permissao="admin.checkins.ver">
                    <CheckinsPage />
                  </ExigePermissao>
                ),
              },
              {
                path: 'checkouts',
                element: (
                  <ExigePermissao permissao="admin.checkins.ver">
                    <CheckoutsPage />
                  </ExigePermissao>
                ),
              },
              {
                path: 'fichas',
                element: (
                  <ExigePermissao permissao="admin.fichas.ver">
                    <FichasPage />
                  </ExigePermissao>
                ),
              },
              {
                path: 'banners',
                element: (
                  <ExigePermissao permissao="admin.banners.gerenciar">
                    <BannersPage />
                  </ExigePermissao>
                ),
              },
              {
                path: 'mailing',
                element: (
                  <ExigePermissao permissao="admin.mailing.ver">
                    <MailingPage />
                  </ExigePermissao>
                ),
              },
              {
                path: 'paginas',
                element: (
                  <ExigePermissao permissao="admin.paginas.gerenciar">
                    <PaginasPage />
                  </ExigePermissao>
                ),
              },
              {
                path: 'paginas/nova',
                element: (
                  <ExigePermissao permissao="admin.paginas.gerenciar">
                    <PaginaEditorPage />
                  </ExigePermissao>
                ),
              },
              {
                path: 'paginas/:id',
                element: (
                  <ExigePermissao permissao="admin.paginas.gerenciar">
                    <PaginaEditorPage />
                  </ExigePermissao>
                ),
              },
              {
                path: 'frete',
                element: (
                  <ExigePermissao permissao="admin.config.gerenciar">
                    <FretePage />
                  </ExigePermissao>
                ),
              },
              { path: 'frete-sankhya', element: <Navigate to="/frete" replace /> },
              {
                path: 'catalogo-erp',
                element: (
                  <ExigePermissao permissao="admin.catalogo.gerenciar">
                    <CatalogoErpPage />
                  </ExigePermissao>
                ),
              },
              {
                path: 'exclusao-dados',
                element: (
                  <ExigePermissao permissao="admin.exclusao_dados.ver">
                    <ExclusaoDadosPage />
                  </ExigePermissao>
                ),
              },
              {
                path: 'configuracoes',
                element: (
                  <ExigePermissao permissao="admin.config.gerenciar">
                    <SettingsPage />
                  </ExigePermissao>
                ),
              },
              {
                path: 'licenca',
                element: (
                  <ExigePermissao permissao={SO_ADMIN}>
                    <LicencaPage />
                  </ExigePermissao>
                ),
              },
            ],
          },
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to="/login" replace /> },
]);

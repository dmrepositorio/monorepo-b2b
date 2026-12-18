import { createBrowserRouter, Navigate } from 'react-router-dom';
import { AuthGuard, LoginPublicGate } from './components/layout/AuthGuard';
import { MainLayout } from './components/layout/MainLayout';
import { ExigePermissao } from './components/layout/ExigePermissao';
import LoginPage from './pages/auth/LoginPage';
import SignUpPage from './pages/auth/SignUpPage';
import DashboardPage from './pages/dashboard/DashboardPage';
import UsersPage from './pages/users/UsersPage';
import UserNewPage from './pages/users/UserNewPage';
import UserDetailPage from './pages/users/UserDetailPage';
import VendedoresPage from './pages/vendedores/VendedoresPage';
import CheckinsPage from './pages/checkins/CheckinsPage';
import CheckoutsPage from './pages/checkouts/CheckoutsPage';
import FichasPage from './pages/fichas/FichasPage';
import BannersPage from './pages/banners/BannersPage';
import MailingPage from './pages/mailing/MailingPage';
import SettingsPage from './pages/settings/SettingsPage';
import ExclusaoDadosPage from './pages/exclusao/ExclusaoDadosPage';
import PaginasPage from './pages/paginas/PaginasPage';
import PaginaEditorPage from './pages/paginas/PaginaEditorPage';
import CondicoesPagamentoPage from './pages/condicoes/CondicoesPagamentoPage';
import FreteSankhyaPage from './pages/frete/FreteSankhyaPage';
import MetasPage from './pages/metas/MetasPage';
import CatalogoErpPage from './pages/catalogo-erp/CatalogoErpPage';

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
            path: 'condicoes-pagamento',
            element: (
              <ExigePermissao permissao="admin.config.gerenciar">
                <CondicoesPagamentoPage />
              </ExigePermissao>
            ),
          },
          {
            path: 'frete-sankhya',
            element: (
              <ExigePermissao permissao="admin.config.gerenciar">
                <FreteSankhyaPage />
              </ExigePermissao>
            ),
          },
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
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to="/login" replace /> },
]);

import { createBrowserRouter, Navigate } from 'react-router-dom';
import { AuthGuard, LoginPublicGate } from './components/layout/AuthGuard';
import { MainLayout } from './components/layout/MainLayout';
import LoginPage from './pages/auth/LoginPage';
import SignUpPage from './pages/auth/SignUpPage';
import DashboardPage from './pages/dashboard/DashboardPage';
import UsersPage from './pages/users/UsersPage';
import UserNewPage from './pages/users/UserNewPage';
import UserDetailPage from './pages/users/UserDetailPage';
import CheckinsPage from './pages/checkins/CheckinsPage';
import FichasPage from './pages/fichas/FichasPage';
import BannersPage from './pages/banners/BannersPage';
import MailingPage from './pages/mailing/MailingPage';
import SettingsPage from './pages/settings/SettingsPage';
import ExclusaoDadosPage from './pages/exclusao/ExclusaoDadosPage';
import PaginasPage from './pages/paginas/PaginasPage';
import PaginaEditorPage from './pages/paginas/PaginaEditorPage';

export const router = createBrowserRouter([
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
          { path: 'usuarios', element: <UsersPage /> },
          { path: 'usuarios/novo', element: <UserNewPage /> },
          { path: 'usuarios/:id', element: <UserDetailPage /> },
          { path: 'checkins', element: <CheckinsPage /> },
          { path: 'fichas', element: <FichasPage /> },
          { path: 'banners', element: <BannersPage /> },
          { path: 'mailing', element: <MailingPage /> },
          { path: 'paginas', element: <PaginasPage /> },
          { path: 'paginas/nova', element: <PaginaEditorPage /> },
          { path: 'paginas/:id', element: <PaginaEditorPage /> },
          { path: 'exclusao-dados', element: <ExclusaoDadosPage /> },
          { path: 'configuracoes', element: <SettingsPage /> },
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to="/login" replace /> },
]);

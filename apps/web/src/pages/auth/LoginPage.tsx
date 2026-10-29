import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Zap } from 'lucide-react';
import { SocialLogo } from '@/components/brand/social-logo';
import { ArcRevealHero } from '@/components/ui/arc-reveal-hero';
import { AuthSlidePanel } from '@/components/auth/auth-slide-panel';
import { adminLogin, apiErrorMessage, gatewayLogin } from '../../lib/api';
import { useAuthStore } from '../../store/auth.store';
import { destinoAposLogin } from '../../components/layout/AuthGuard';
import { cn } from '@/lib/utils';

const INTRO_KEY = 'social-b2b-intro-v1';
const ADMIN_TEST_EMAIL =
  import.meta.env.VITE_ADMIN_TEST_EMAIL ?? 'admin@socialdistribuidora.com.br';
const ADMIN_TEST_PASSWORD = import.meta.env.VITE_ADMIN_TEST_PASSWORD ?? 'social123';

function formatCnpj(value: string) {
  const digits = value.replace(/\D/g, '').slice(0, 14);
  return digits
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2');
}

export default function LoginPage() {
  const [isSeller, setIsSeller] = useState(true);
  const [adminMode, setAdminMode] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [loading, setLoading] = useState(false);
  const login = useAuthStore((s) => s.login);
  const navigate = useNavigate();
  const { search } = useLocation();

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const password = String(fd.get('password') ?? '');
    setError('');
    setInfo('');
    setLoading(true);

    try {
      if (adminMode) {
        const email = String(fd.get('email') ?? '').trim();
        await login(email, password);
        navigate(destinoAposLogin(search));
        return;
      }

      if (isSeller) {
        const username = String(fd.get('username') ?? '').trim();
        const result = await gatewayLogin('seller', { username, password });
        if (!result.autorizado) {
          setError(result.motivo || 'Login não autorizado');
          return;
        }
        setInfo(
          'Login de vendedor confirmado. Para pedidos e carteira, use o app Força de Vendas no celular.',
        );
        return;
      }

      const cgc_cpf = String(fd.get('cgc_cpf') ?? '').replace(/\D/g, '');
      const result = await gatewayLogin('b2b', { cgc_cpf, password });
      if (!result.autorizado) {
        setError(result.motivo || 'Login não autorizado');
        return;
      }
      setInfo('Empresa autenticada. O portal completo está no aplicativo Força de Vendas.');
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível entrar. Verifique os dados.'));
    } finally {
      setLoading(false);
    }
  };

  const fillTestSeller = () => {
    const form = document.getElementById('login-form') as HTMLFormElement | null;
    if (!form) return;
    const user = form.elements.namedItem('username') as HTMLInputElement | null;
    const pass = form.elements.namedItem('password') as HTMLInputElement | null;
    if (user) user.value = 'GILLIARD.DEV';
    if (pass) pass.value = 'social123';
    setIsSeller(true);
    setAdminMode(false);
    setError('');
    setInfo('');
  };

  const fillTestAdmin = () => {
    const form = document.getElementById('login-form') as HTMLFormElement | null;
    if (!form) return;
    const email = form.elements.namedItem('email') as HTMLInputElement | null;
    const pass = form.elements.namedItem('password') as HTMLInputElement | null;
    if (email) email.value = ADMIN_TEST_EMAIL;
    if (pass) pass.value = ADMIN_TEST_PASSWORD;
    setAdminMode(true);
    setError('');
    setInfo('');
  };

  return (
    <ArcRevealHero storageKey={INTRO_KEY}>
      <div className="flex min-h-[100dvh] items-center justify-center px-3 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-4 lg:p-8">
        <div className="w-full max-w-md overflow-hidden rounded-[1.75rem] bg-white shadow-2xl lg:max-w-6xl lg:grid lg:min-h-[min(720px,92vh)] lg:max-w-none lg:grid-cols-2 lg:rounded-[2rem]">
          <div className="lg:hidden">
            <AuthSlidePanel compact />
          </div>

          <div className="flex flex-col justify-center p-5 sm:p-8 lg:p-12">
            <SocialLogo className="mb-6 lg:mb-8" />

            <div className="mb-6 flex items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold text-social-ink sm:text-3xl">Entrar</h1>
                <p className="mt-1 text-sm text-slate-600">
                  {adminMode
                    ? 'Painel administrativo B2B'
                    : 'Acesse a Força de Vendas Social Distribuidora.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAdminMode((v) => !v);
                  setError('');
                  setInfo('');
                }}
                className="shrink-0 text-xs font-medium text-social-orange underline-offset-2 hover:underline"
              >
                {adminMode ? 'Voltar ao app' : 'Painel admin'}
              </button>
            </div>

            <form id="login-form" className="space-y-4" onSubmit={onSubmit}>
              {adminMode ? (
                <label className="block text-sm font-semibold text-social-ink">
                  E-mail
                  <input
                    name="email"
                    type="email"
                    autoComplete="username"
                    required
                    className="mt-2 w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none ring-social-orange/30 focus:ring-2"
                  />
                </label>
              ) : (
                <>
                  <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-200 px-4 py-3">
                    <input
                      type="checkbox"
                      checked={isSeller}
                      onChange={(e) => setIsSeller(e.target.checked)}
                      className="h-4 w-4 accent-social-orange"
                    />
                    <span className="text-sm font-semibold text-social-ink">Sou Vendedor(a)</span>
                  </label>

                  <label className="block text-sm font-semibold text-social-ink">
                    {isSeller ? 'Usuário' : 'CNPJ'}
                    <input
                      key={isSeller ? 'seller' : 'company'}
                      name={isSeller ? 'username' : 'cgc_cpf'}
                      type={isSeller ? 'text' : 'text'}
                      inputMode={isSeller ? 'text' : 'numeric'}
                      autoComplete="username"
                      required
                      placeholder={isSeller ? 'Usuário' : '00.000.000/0000-00'}
                      onChange={
                        isSeller
                          ? undefined
                          : (e) => {
                              e.target.value = formatCnpj(e.target.value);
                            }
                      }
                      className="mt-2 w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none ring-social-orange/30 focus:ring-2"
                    />
                  </label>
                </>
              )}

              <label className="block text-sm font-semibold text-social-ink">
                Senha
                <div className="relative mt-2">
                  <input
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    placeholder="Senha"
                    className="w-full rounded-xl border border-slate-200 px-4 py-3 pr-11 text-sm outline-none ring-social-orange/30 focus:ring-2"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                    aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </label>

              {adminMode ? (
                <button
                  type="button"
                  onClick={fillTestAdmin}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-social-orange/50 bg-social-orange-tint px-4 py-2.5 text-sm font-medium text-social-orange hover:border-social-orange"
                >
                  <Zap className="h-4 w-4" />
                  Preencher admin (teste)
                </button>
              ) : null}

              {!adminMode && isSeller ? (
                <button
                  type="button"
                  onClick={fillTestSeller}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-social-orange/50 bg-social-orange-tint px-4 py-2.5 text-sm font-medium text-social-orange hover:border-social-orange"
                >
                  <Zap className="h-4 w-4" />
                  Preencher vendedor (teste)
                </button>
              ) : null}

              {error ? <p className="text-sm text-red-600">{error}</p> : null}
              {info ? <p className="text-sm text-emerald-700">{info}</p> : null}

              <button
                type="submit"
                disabled={loading}
                className={cn(
                  'w-full rounded-xl bg-social-orange px-4 py-3 text-sm font-semibold text-white transition hover:bg-social-orange-hover disabled:opacity-60',
                )}
              >
                {loading ? 'Entrando…' : 'Entrar'}
              </button>
            </form>

            {!adminMode ? (
              <p className="mt-6 text-sm text-slate-600">
                Não possui conta?{' '}
                <Link to="/cadastro" className="font-semibold text-social-orange hover:underline">
                  Cadastre-se
                </Link>
              </p>
            ) : null}
          </div>

          <div className="hidden p-4 lg:block lg:p-6">
            <AuthSlidePanel className="h-full min-h-[640px]" />
          </div>
        </div>
      </div>
    </ArcRevealHero>
  );
}

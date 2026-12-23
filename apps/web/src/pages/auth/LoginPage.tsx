import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { SocialLogo } from '@/components/brand/social-logo';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { apiErrorMessage, gatewayLogin } from '../../lib/api';
import { useAuthStore } from '../../store/auth.store';
import { destinoAposLogin } from '../../components/layout/AuthGuard';
import { useMarcaPainel, useTituloAba } from '@/lib/marca';

function formatCnpj(value: string) {
  const digits = value.replace(/\D/g, '').slice(0, 14);
  return digits
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2');
}

export default function LoginPage() {
  const marca = useMarcaPainel();
  useTituloAba('Entrar');
  const [isSeller, setIsSeller] = useState(true);
  const [adminMode, setAdminMode] = useState(true);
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

  return (
    <main className="grid min-h-svh bg-background text-foreground lg:grid-cols-2">
      <div className="flex flex-col gap-4 p-6 md:p-10">
        <div className="flex justify-center md:justify-start">
          <SocialLogo variant="horizontal" className="h-10 w-auto" />
        </div>
        <div className="flex flex-1 items-center justify-center">
          <Card className="w-full max-w-sm">
            <CardHeader className="space-y-1">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-semibold leading-none tracking-tight">Entrar</h1>
                  <CardDescription className="mt-1.5">
                    {adminMode
                      ? 'Painel administrativo B2B'
                      : `Acesse a Força de Vendas ${marca.nome}.`}
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="h-auto shrink-0 p-0"
                  onClick={() => {
                    setAdminMode((v) => !v);
                    setError('');
                    setInfo('');
                  }}
                >
                  {adminMode ? 'Vendedor ou cliente' : 'Painel admin'}
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <form id="login-form" className="grid gap-4" onSubmit={onSubmit}>
                {adminMode ? (
                  <div className="grid gap-2">
                    <Label htmlFor="email">E-mail</Label>
                    <Input id="email" name="email" type="email" autoComplete="username" required />
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-2">
                      <Switch id="vendedor" checked={isSeller} onCheckedChange={setIsSeller} />
                      <Label htmlFor="vendedor">Sou Vendedor(a)</Label>
                    </div>
                    <div className="grid gap-2">
                      <Label htmlFor="usuario">{isSeller ? 'Usuário' : 'CNPJ'}</Label>
                      <Input
                        id="usuario"
                        key={isSeller ? 'seller' : 'company'}
                        name={isSeller ? 'username' : 'cgc_cpf'}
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
                      />
                    </div>
                  </>
                )}

                <div className="grid gap-2">
                  <Label htmlFor="senha">Senha</Label>
                  <div className="relative">
                    <Input
                      id="senha"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      placeholder="Senha"
                      className="pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-1 top-1/2 -translate-y-1/2 rounded-md p-2 text-muted-foreground hover:text-foreground"
                      aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
                {info ? <p className="text-sm text-success" role="status">{info}</p> : null}

                <Button type="submit" disabled={loading} className="w-full">
                  {loading ? 'Entrando…' : 'Entrar'}
                </Button>
              </form>

              {!adminMode ? (
                <p className="mt-6 text-center text-sm text-muted-foreground">
                  Não possui conta?{' '}
                  <Link to="/cadastro" className="font-medium text-primary underline-offset-4 hover:underline">
                    Cadastre-se
                  </Link>
                </p>
              ) : null}
            </CardContent>
          </Card>
        </div>
      </div>

      <div className="relative hidden overflow-hidden bg-[var(--sidebar)] lg:flex lg:flex-col lg:justify-end lg:p-12">
        <div aria-hidden className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,var(--primary-soft),transparent_60%)]" />
        <div className="relative max-w-md">
          <p className="text-sm font-medium text-primary">{marca.nome}</p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight">
            Pedidos, carteira e visitas num só lugar.
          </h2>
          <p className="mt-3 text-muted-foreground">
            Catálogo, preços e estoque direto do ERP, para a equipe comercial e para os clientes.
          </p>
        </div>
      </div>
    </main>
  );
}

import { Link } from 'react-router-dom';
import { SocialLogo } from '@/components/brand/social-logo';

export default function SignUpPage() {
  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-gradient-to-br from-social-orange via-social-orange-hover to-social-orange-dark px-3 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-4">
      <div className="w-full max-w-md rounded-[1.75rem] bg-card p-6 text-foreground shadow-2xl sm:p-8">
        <SocialLogo className="mb-6" />
        <h1 className="text-2xl font-bold">Criar conta</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          O cadastro de empresa (CNPJ) é feito pelo aplicativo Força de Vendas ou com
          apoio do seu vendedor. Contas de vendedor são criadas pela equipe
          interna.
        </p>
        <ul className="mt-6 space-y-2 text-sm text-foreground">
          <li>• Empresa: use o app e conclua o cadastro com CNPJ e dados da loja.</li>
          <li>• Vendedor(a): solicite acesso ao suporte ou gestor comercial.</li>
        </ul>
        <Link
          to="/login"
          className="mt-8 inline-flex w-full items-center justify-center rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
        >
          Voltar para entrar
        </Link>
      </div>
    </main>
  );
}

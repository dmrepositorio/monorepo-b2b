import { Link } from 'react-router-dom';
import { SocialLogo } from '@/components/brand/social-logo';

export default function SignUpPage() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-gradient-to-br from-social-orange via-social-orange-hover to-social-orange-dark px-3 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-4">
      <div className="w-full max-w-md rounded-[1.75rem] bg-white p-6 shadow-2xl sm:p-8">
        <SocialLogo className="mb-6" />
        <h1 className="text-2xl font-bold text-social-ink">Criar conta</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          O cadastro de empresa (CNPJ) é feito pelo aplicativo Força de Vendas ou com
          apoio do seu vendedor Social. Contas de vendedor são criadas pela equipe
          interna.
        </p>
        <ul className="mt-6 space-y-2 text-sm text-slate-700">
          <li>• Empresa: use o app e conclua o cadastro com CNPJ e dados da loja.</li>
          <li>• Vendedor(a): solicite acesso ao suporte ou gestor comercial.</li>
        </ul>
        <Link
          to="/login"
          className="mt-8 inline-flex w-full items-center justify-center rounded-xl bg-social-orange px-4 py-3 text-sm font-semibold text-white hover:bg-social-orange-hover"
        >
          Voltar para entrar
        </Link>
      </div>
    </div>
  );
}

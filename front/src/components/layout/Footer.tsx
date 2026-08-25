import type { ReactNode } from 'react';
import {
  FacebookLogo,
  FlagCheckered,
  InstagramLogo,
  LinkedinLogo,
  ShieldCheck,
  YoutubeLogo,
} from '@phosphor-icons/react/dist/ssr';
import { cn } from '@/lib/cn';

export type FooterProps = {
  /** Login usa a versão curta (só a barra inferior). */
  variant?: 'full' | 'short';
  className?: string;
};

export function Footer({ variant = 'full', className }: FooterProps) {
  return (
    <footer className={cn('bg-dark-2 text-white', className)}>
      {variant === 'full' ? (
        <div className="mx-auto grid max-w-container gap-10 px-6 py-12 sm:grid-cols-2 loja:grid-cols-5">
          <div className="loja:col-span-1">
            <div className="mb-4 flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-[10px] bg-accent">
                <FlagCheckered size={18} weight="fill" />
              </span>
              <span className="font-black italic uppercase tracking-[-0.01em]">
                Social
              </span>
            </div>
            <p className="text-[13px] leading-relaxed text-white/60">
              Distribuidora de peças e acessórios automotivos. Atendimento
              exclusivo para pessoa jurídica.
            </p>
          </div>

          <FooterCol titulo="Ajuda">
            <a href="/garantia">Garantia</a>
            <a href="/pedidos">Meus pedidos</a>
            <a href="/entrar">Área do cliente</a>
          </FooterCol>

          <FooterCol titulo="Atendimento">
            {/* Horário e 0800 não vêm da API — o design cita os blocos,
                os números reais ficam para quando houver fonte. */}
            <span>Segunda a sexta</span>
            <span>0800</span>
          </FooterCol>

          <FooterCol titulo="Segurança">
            <span className="inline-flex items-center gap-2">
              <ShieldCheck size={16} weight="fill" className="text-success-2" />
              Ambiente seguro
            </span>
          </FooterCol>

          <FooterCol titulo="Formas de pagamento">
            {/* Condições reais saem de GET /api/negotiations (logado).
                Sem sessão não inventamos bandeira nem Pix. */}
            <span className="rounded-pill border border-white/15 px-3 py-1 text-[11px] font-bold tracking-wide">
              A combinar no pedido
            </span>
          </FooterCol>
        </div>
      ) : null}

      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-container flex-col items-center justify-between gap-3 px-6 py-4 text-[12px] text-white/45 loja:flex-row">
          <span>© {new Date().getFullYear()} Social Distribuidora</span>
          <div className="flex items-center gap-3 text-white/70">
            {/* URLs das redes não existem na API. */}
            <FacebookLogo size={18} />
            <InstagramLogo size={18} />
            <LinkedinLogo size={18} />
            <YoutubeLogo size={18} />
          </div>
        </div>
      </div>
    </footer>
  );
}

function FooterCol({
  titulo,
  children,
}: {
  titulo: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 text-[13px] text-white/70">
      <p className="mb-1 font-mono text-[11px] font-bold uppercase tracking-[0.20em] text-white/45">
        {titulo}
      </p>
      {children}
    </div>
  );
}

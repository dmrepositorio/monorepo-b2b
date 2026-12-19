import { cn } from '@/lib/utils';
import { useMarcaPainel } from '@/lib/marca';
import logoStacked from '@/assets/brand/logo-stacked.png';
import logoHorizontal from '@/assets/brand/logo-horizontal.svg';

type SocialLogoProps = {
  className?: string;
  /** Empilhada (app/site) ou horizontal (API). */
  variant?: 'stacked' | 'horizontal';
};

/** Logo da marca configurada no painel; sem ela, o desenho da Social. */
export function SocialLogo({ className, variant = 'stacked' }: SocialLogoProps) {
  const marca = useMarcaPainel();
  // Enquanto lê, nada: evita piscar o logo padrão numa instância com marca.
  if (marca.carregando) return <div className={cn('h-24', className)} aria-hidden />;
  if (marca.logoUrl) {
    return (
      <img
        src={marca.logoUrl}
        alt={marca.nome}
        className={cn('h-24 w-auto max-w-full object-contain', className)}
      />
    );
  }
  const src = variant === 'horizontal' ? logoHorizontal : logoStacked;

  return (
    <img
      src={src}
      alt="Social Distribuidora — Peças e Acessórios"
      className={cn(
        'h-auto object-contain',
        variant === 'stacked' ? 'h-auto w-[32rem] max-w-full sm:w-[36rem]' : 'h-24 w-auto',
        className,
      )}
    />
  );
}

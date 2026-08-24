import { cn } from '@/lib/utils';
import logoStacked from '@/assets/brand/logo-stacked.png';
import logoHorizontal from '@/assets/brand/logo-horizontal.svg';

type SocialLogoProps = {
  className?: string;
  /** Empilhada (app/site) ou horizontal (API). */
  variant?: 'stacked' | 'horizontal';
};

export function SocialLogo({ className, variant = 'stacked' }: SocialLogoProps) {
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

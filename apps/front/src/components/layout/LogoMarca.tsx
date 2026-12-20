import { cn } from '@/lib/cn';

/** Logo padrão da instância original (a Social), sem nada enviado no painel. */
export const LOGO_SOCIAL = '/logo-social.png';

type Props = {
  logoUrl: string | null;
  nome: string;
  /** A instância tem nome próprio no painel (não é a Social). */
  propria: boolean;
  /** Classes da imagem quando há logo. */
  className?: string;
};

/**
 * Logo da loja. Ordem: o enviado no painel; sem ele, na Social o desenho dela;
 * em outra empresa, a marca desenhada do design system (quadrado `accent` com
 * a inicial no lugar da bandeira + nome 900 itálico em caixa alta), nunca o
 * logo da Social.
 */
export function LogoMarca({ logoUrl, nome, propria, className }: Props) {
  if (logoUrl || !propria) {
    return <img src={logoUrl ?? LOGO_SOCIAL} alt={nome} className={className} />;
  }
  return <MarcaDesenhada nome={nome} />;
}

export function InicialMarca({ nome, className }: { nome: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex size-[42px] shrink-0 items-center justify-center rounded-[10px] bg-accent text-[20px] font-black italic uppercase text-white',
        className,
      )}
    >
      {nome.trim().charAt(0)}
    </span>
  );
}

export function MarcaDesenhada({
  nome,
  slogan,
  claro = false,
}: {
  nome: string;
  slogan?: string;
  /** Texto branco (fundo escuro, como no login). */
  claro?: boolean;
}) {
  return (
    <span className="inline-flex min-w-0 items-center gap-3">
      <InicialMarca nome={nome} />
      <span className="min-w-0 leading-none">
        <span
          className={cn(
            'block truncate text-[20px] font-black italic uppercase tracking-[-0.01em]',
            claro ? 'text-white' : 'text-ink',
          )}
        >
          {nome}
        </span>
        {slogan ? (
          <span
            className={cn(
              'mt-0.5 block truncate text-[9.5px] font-bold uppercase tracking-[0.15em]',
              claro ? 'text-white/55' : 'text-muted',
            )}
          >
            {slogan}
          </span>
        ) : null}
      </span>
    </span>
  );
}

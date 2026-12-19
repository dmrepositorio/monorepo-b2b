import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useMarcaPainel } from '@/lib/marca';

export type AuthSlide = {
  image: string;
  title: string;
  subtitle: string;
  pills?: string[];
};

const DEFAULT_SLIDES: AuthSlide[] = [
  {
    image:
      'https://images.unsplash.com/photo-1486262715619-67b85e0b08d3?auto=format&fit=crop&w=1200&q=80',
    title: 'Peças & Acessórios',
    subtitle: 'Catálogo completo para o dia a dia da oficina e da autopeças.',
    pills: ['Estoque', 'Catálogo'],
  },
  {
    image:
      'https://images.unsplash.com/photo-1625047509248-ec889cbff17f?auto=format&fit=crop&w=1200&q=80',
    title: 'Força de Vendas',
    subtitle: 'Pedidos, carteira e visitas num só lugar — feito para o vendedor Social.',
    pills: ['Carteira', 'Visitas'],
  },
  {
    image:
      'https://images.unsplash.com/photo-1601584115197-04ecc0da31d7?auto=format&fit=crop&w=1200&q=80',
    title: 'Entrega ágil',
    subtitle: 'Mais agilidade na rota comercial e no relacionamento com o cliente.',
    pills: ['Logística', 'B2B'],
  },
];

type Props = {
  slides?: AuthSlide[];
  className?: string;
  /** Hero curto no topo do card (mobile). */
  compact?: boolean;
};

export function AuthSlidePanel({ slides = DEFAULT_SLIDES, className, compact = false }: Props) {
  const marca = useMarcaPainel();
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setIndex((i) => (i + 1) % slides.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [slides.length]);

  const slide = slides[index];

  const prev = () => setIndex((i) => (i - 1 + slides.length) % slides.length);
  const next = () => setIndex((i) => (i + 1) % slides.length);

  return (
    <div
      className={cn(
        'relative overflow-hidden bg-social-ink shadow-2xl',
        compact
          ? 'min-h-[220px] rounded-none sm:min-h-[260px]'
          : 'min-h-[320px] rounded-[2rem] lg:min-h-full',
        className,
      )}
    >
      {slides.map((item, i) => (
        <img
          key={item.image}
          src={item.image}
          alt=""
          className={cn(
            'absolute inset-0 h-full w-full object-cover transition-opacity duration-700',
            i === index ? 'opacity-100' : 'opacity-0',
          )}
        />
      ))}

      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/35 to-black/20" />

      <div
        className={cn(
          'relative z-10 flex h-full flex-col',
          compact ? 'min-h-[220px] p-4 sm:min-h-[260px] sm:p-5' : 'min-h-[320px] p-6 lg:min-h-full lg:p-8',
        )}
      >
        <div className="flex flex-wrap gap-2">
          {slide.pills?.map((pill) => (
            <span
              key={pill}
              className="rounded-full border border-white/25 bg-white/15 px-3 py-1 text-xs font-medium text-white backdrop-blur-sm"
            >
              {pill}
            </span>
          ))}
        </div>

        <div className={cn('mt-auto space-y-3', compact && 'space-y-2')}>
          <div
            className={cn(
              'rounded-3xl border border-white/20 bg-white/10 backdrop-blur-md',
              compact ? 'p-4' : 'p-5',
            )}
          >
            <p
              className={cn(
                'font-semibold leading-snug text-white',
                compact ? 'text-base' : 'text-lg lg:text-xl',
              )}
            >
              {slide.title}
            </p>
            <p className={cn('leading-relaxed text-white/85', compact ? 'mt-1 text-xs' : 'mt-2 text-sm')}>
              {slide.subtitle}
            </p>
            {!compact ? (
              <>
                <p className="mt-4 text-sm font-semibold text-white">{marca.nome}</p>
                <p className="text-xs text-white/75">Equipe comercial</p>
              </>
            ) : null}
          </div>

          <div className="flex items-center justify-between">
            <div className="flex gap-2">
              {slides.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  aria-label={`Slide ${i + 1}`}
                  onClick={() => setIndex(i)}
                  className={cn(
                    'h-2 rounded-full transition-all',
                    i === index ? 'w-6 bg-white' : 'w-2 bg-white/40',
                  )}
                />
              ))}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={prev}
                aria-label="Slide anterior"
                className={cn(
                  'flex items-center justify-center rounded-full bg-white/90 text-social-ink shadow',
                  compact ? 'h-8 w-8' : 'h-10 w-10',
                )}
              >
                <ChevronLeft className={compact ? 'h-4 w-4' : 'h-5 w-5'} />
              </button>
              <button
                type="button"
                onClick={next}
                aria-label="Próximo slide"
                className={cn(
                  'flex items-center justify-center rounded-full bg-white/90 text-social-ink shadow',
                  compact ? 'h-8 w-8' : 'h-10 w-10',
                )}
              >
                <ChevronRight className={compact ? 'h-4 w-4' : 'h-5 w-5'} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

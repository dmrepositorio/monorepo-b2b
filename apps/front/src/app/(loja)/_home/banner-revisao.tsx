import Link from 'next/link';
import { Pill } from '@/components/ui/Pill';

/**
 * Banner editorial. Não há campanha/revisão na API — as pílulas só
 * disparam a busca textual que já existe.
 */
const ITENS = [
  { q: 'oleo', label: 'Óleo' },
  { q: 'filtro de oleo', label: 'Filtro de óleo' },
  { q: 'filtro de ar', label: 'Filtro de ar' },
  { q: 'palheta', label: 'Palheta' },
  { q: 'pastilha', label: 'Pastilha' },
  { q: 'vela', label: 'Vela' },
  { q: 'correia', label: 'Correia' },
  { q: 'fluido de freio', label: 'Fluido de freio' },
] as const;

export function BannerRevisao() {
  return (
    <section
      aria-labelledby="home-revisao"
      className="overflow-hidden rounded-card-lg bg-dark-2 px-8 py-10 text-white loja:px-12 loja:py-12"
    >
      <div className="grid items-center gap-8 loja:grid-cols-[1.1fr_0.9fr]">
        <h2 id="home-revisao" className="max-w-lg">
          <span className="box-decoration-clone bg-accent px-[0.35em] py-[0.12em] text-[28px] font-black italic uppercase leading-[1.35] tracking-[-0.01em] loja:text-[36px]">
            Tudo para a revisão do seu cliente
          </span>
        </h2>
        <div className="flex flex-wrap gap-2">
          {ITENS.map((item) => (
            <Link key={item.q} href={`/busca?q=${encodeURIComponent(item.q)}`}>
              <Pill variant="default" className="bg-white/10 text-white hover:bg-white/20">
                {item.label}
              </Pill>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

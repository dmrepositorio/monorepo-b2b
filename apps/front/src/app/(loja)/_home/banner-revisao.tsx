import Image from 'next/image';
import Link from 'next/link';
import { Pill } from '@/components/ui/Pill';
import linhaNova from '../../../../public/banners/linha-nova.jpg';
import ofertaRelampago from '../../../../public/banners/oferta-relampago.jpg';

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
      className="grid gap-4 loja:grid-cols-[1.15fr_0.85fr]"
    >
      <div className="relative overflow-hidden rounded-[20px] text-white">
        <div className="absolute inset-0 bg-[#0b1020]" aria-hidden>
          <Image
            src={ofertaRelampago}
            alt=""
            fill
            sizes="(min-width: 1150px) 60vw, 100vw"
            className="object-cover object-[78%_center]"
            priority
          />
        </div>
        <div
          className="absolute inset-0 bg-gradient-to-r from-[#0b1020] via-[#0b1020]/88 to-[#0b1020]/25"
          aria-hidden
        />
        <div className="relative z-10 px-5 py-7 sm:px-8 loja:px-10">
          <h2
            id="home-revisao"
            className="text-[22px] font-extrabold tracking-[0.04em]"
          >
            Oferta relâmpago
          </h2>
          <p className="mt-2 text-[13px] text-white/78">Revisão do seu cliente.</p>
          <p className="mt-1 text-[12px] text-white/55">Busca que já existe — sem preço inventado.</p>
          <div className="mt-5 flex flex-wrap gap-2">
            {ITENS.slice(0, 4).map((item) => (
              <Link key={item.q} href={`/busca?q=${encodeURIComponent(item.q)}`}>
                <Pill variant="default" className="bg-white/10 text-white hover:bg-white/20">
                  {item.label}
                </Pill>
              </Link>
            ))}
          </div>
          <Link
            href="/busca"
            className="mt-6 inline-flex h-[38px] items-center rounded-pill border border-white/35 px-[18px] text-[13px] font-bold text-white"
          >
            Ver ofertas
          </Link>
        </div>
      </div>
      <div className="relative overflow-hidden rounded-[20px]">
        <div className="absolute inset-0 bg-[#f3f4f7]" aria-hidden>
          <Image
            src={linhaNova}
            alt=""
            fill
            sizes="(min-width: 1150px) 40vw, 100vw"
            className="object-cover object-[82%_center]"
            priority
          />
        </div>
        <div
          className="absolute inset-0 bg-gradient-to-r from-white via-white/88 to-white/20"
          aria-hidden
        />
        <div className="relative z-10 px-5 py-7 sm:px-8 loja:px-10">
          <h2 className="text-[22px] font-extrabold text-ink">Linha nova</h2>
          <p className="mt-2 text-[13px] text-ink-2">Chegou no estoque</p>
          <div className="mt-5 flex flex-wrap gap-2">
            {ITENS.slice(4).map((item) => (
              <Link key={item.q} href={`/busca?q=${encodeURIComponent(item.q)}`}>
                <Pill variant="default">{item.label}</Pill>
              </Link>
            ))}
          </div>
          <Link
            href="/busca"
            className="mt-6 inline-flex h-[38px] items-center rounded-pill bg-ink px-[18px] text-[13px] font-bold text-white"
          >
            Ver novidades
          </Link>
        </div>
      </div>
    </section>
  );
}

import Link from 'next/link';
import { bannerDoEspaco } from '@/lib/api/banners';

/**
 * Faixa de ponta a ponta da tela, abaixo dos mais procurados. A arte vem do
 * painel (Banners → "Home — faixa larga"), 1920 × 400 px. A altura segue a
 * proporção da imagem, então nada é cortado.
 */
export async function BannerFaixa() {
  const banner = await bannerDoEspaco('home_revisao');
  if (!banner) return null;

  const imagem = (
    // eslint-disable-next-line @next/next/no-img-element -- URL assinada do MinIO, muda a cada hora
    <img src={banner.url} alt={banner.titulo ?? ''} className="block h-auto w-full" />
  );

  return (
    <section aria-label={banner.titulo ?? 'Campanha'} className="mt-12 loja:mt-14">
      {banner.link ? <Link href={banner.link}>{imagem}</Link> : imagem}
    </section>
  );
}

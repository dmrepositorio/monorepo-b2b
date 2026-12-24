import 'server-only';

import { apiServer, SSR_VITRINE_TIMEOUT_MS } from './server';

export type BannerPublico = {
  id: number;
  url: string;
  /** Recorte próprio para o celular; nulo = a arte do computador, inteira. */
  url_celular?: string | null;
  titulo: string | null;
  link: string | null;
};

export type BannersDoEspaco = {
  banners: BannerPublico[];
  /** Tempo de cada arte, nos espaços que giram. */
  segundos: number;
};

/**
 * Artes ligadas e dentro da agenda de um espaço do painel (Banners), na ordem
 * da rotação. A API já filtra ligado/agenda. Sem resposta, o espaço some —
 * banner não pode derrubar a página.
 */
export async function bannersDoEspaco(slot: string): Promise<BannersDoEspaco> {
  try {
    const data = await apiServer<{ banners: BannerPublico[]; segundos?: number }>(
      `/banners?slot=${encodeURIComponent(slot)}`,
      { timeoutMs: SSR_VITRINE_TIMEOUT_MS, token: null },
    );
    return { banners: data.banners, segundos: data.segundos ?? 6 };
  } catch {
    return { banners: [], segundos: 6 };
  }
}

/** A primeira arte, para os espaços que não giram. */
export async function bannerDoEspaco(slot: string): Promise<BannerPublico | null> {
  return (await bannersDoEspaco(slot)).banners[0] ?? null;
}

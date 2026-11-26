import 'server-only';

import { apiServer, SSR_VITRINE_TIMEOUT_MS } from './server';

export type BannerPublico = {
  id: number;
  url: string;
  titulo: string | null;
  link: string | null;
};

/**
 * Primeira arte ligada e dentro da agenda de um espaço do painel (Banners).
 * A API já filtra ligado/agenda. Sem resposta, o espaço some — banner não
 * pode derrubar a página.
 */
export async function bannerDoEspaco(slot: string): Promise<BannerPublico | null> {
  try {
    const data = await apiServer<{ banners: BannerPublico[] }>(
      `/banners?slot=${encodeURIComponent(slot)}`,
      { timeoutMs: SSR_VITRINE_TIMEOUT_MS, token: null },
    );
    return data.banners[0] ?? null;
  } catch {
    return null;
  }
}

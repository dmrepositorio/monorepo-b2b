import { bannerDoEspaco } from '@/lib/api/banners';
import { PopupLojaCliente } from './PopupLojaCliente';

/**
 * Popup do painel (Banners → "Popup ao entrar no site"), 1080 × 1080 px.
 * Abre a cada entrada ou recarga da página; a agenda de entrar/sair do ar é
 * filtrada pela API.
 */
export async function PopupLoja() {
  const banner = await bannerDoEspaco('popup');
  if (!banner) return null;
  return <PopupLojaCliente banner={banner} />;
}

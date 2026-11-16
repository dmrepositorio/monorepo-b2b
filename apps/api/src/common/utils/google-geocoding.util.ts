import axios from 'axios';
import type { PrismaService } from '../../prisma/prisma.service';

/**
 * Google Geocoding API — o que o check-in (coordenada do cliente) e as
 * Configurações (validar a chave) usam em comum.
 */

/** Cota grátis mensal da Geocoding API (SKU Essentials). */
export function cotaGoogleGeocoding(): number {
  const n = Number(process.env.GOOGLE_GEOCODING_COTA_MENSAL);
  return Number.isFinite(n) && n > 0 ? n : 10_000;
}

/**
 * Chave do contador do mês em `settings`. O Google zera a cota grátis no dia
 * 1º à meia-noite do Pacífico, então o mês é contado no fuso de lá.
 */
export function chaveUsoGoogleGeocoding(agora = new Date()): string {
  const mes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
  }).format(agora);
  return `geocoding_google_uso_${mes}`;
}

/**
 * +1 no contador do mês, numa só instrução: dois check-ins juntos não se
 * perdem. Toda chamada conta na cota, até a que não acha nada.
 */
export async function contarUsoGoogleGeocoding(prisma: PrismaService) {
  await prisma.$executeRaw`
    insert into settings (chave, valor, updated_at)
    values (${chaveUsoGoogleGeocoding()}, '1', now())
    on conflict (chave) do update
      set valor = (coalesce(settings.valor, '0')::int + 1)::text,
          updated_at = now()`;
}

export type RespostaGoogleGeocoding = {
  status: string;
  error_message?: string;
  results?: {
    geometry?: {
      location?: { lat: number; lng: number };
      location_type?: string;
    };
  }[];
};

/** Uma consulta de endereço, já contada na cota. */
export async function consultarGoogleGeocoding(
  prisma: PrismaService,
  chave: string,
  endereco: string,
): Promise<RespostaGoogleGeocoding> {
  try {
    await contarUsoGoogleGeocoding(prisma);
  } catch {
    // Contador é aviso, não trava: a consulta segue mesmo sem contar.
  }

  const { data } = await axios.get<RespostaGoogleGeocoding>(
    'https://maps.googleapis.com/maps/api/geocode/json',
    {
      params: {
        address: endereco,
        components: 'country:BR',
        language: 'pt-BR',
        region: 'br',
        key: chave,
      },
      timeout: 10_000,
    },
  );

  return data;
}

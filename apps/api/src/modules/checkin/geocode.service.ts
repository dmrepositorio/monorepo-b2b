import { Injectable, Logger } from '@nestjs/common';
import axios, { AxiosInstance } from 'axios';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ParceiroEndereco,
  SankhyaRepository,
} from '../sankhya/sankhya.repository';

/** Cota grátis mensal da Geocoding API do Google (SKU Essentials). */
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

/** Precisão que vale como "porta": telhado, trecho numerado ou a própria rua. */
const PRECISAO_GOOGLE = new Set([
  'ROOFTOP',
  'RANGE_INTERPOLATED',
  'GEOMETRIC_CENTER',
]);

/** Coordenada do endereço do cliente, com a procedência. */
export type Coordenada = {
  latitude: number;
  longitude: number;
  origem: 'cadastro' | 'google' | 'apibrasil';
};

/**
 * Resolve o endereço do cliente em coordenada, para o check-in ter contra o
 * que comparar.
 *
 *   1. `TGFPAR.LATITUDE/LONGITUDE` — quando alguém da casa preencheu. É o que
 *      o ERP considera verdade e sai de graça.
 *   2. Google Geocoding, pelo endereço completo — com `GOOGLE_GEOCODING_KEY`.
 *      Resposta só de cidade ou CEP (APPROXIMATE) é recusada: é o mesmo
 *      centro de cidade que levava a vários km de erro.
 *   3. APIBrasil, pelo CEP (`/api/v2/consulta/cep/credits`, R$ 0,04) — só
 *      sem a chave do Google ou com o Google fora do ar.
 *
 * Resolve a cada check-in, sem guardar: foi decisão do Gilliard pagar a
 * consulta toda vez em troca de comparar sempre com o cadastro do momento.
 *
 * ⚠️ A APIBrasil devolve o **centroide do CEP**, não o número da casa. Medido
 * nos 4.271 clientes que têm coordenada de cadastro e dividem CEP com outro:
 * só 28% ficam a menos de 300 m do centro do próprio CEP, e a mediana do erro
 * é 995 m. Onde o cadastro não tem coordenada, o raio do check-in está
 * comparando contra um ponto de rua, não contra a porta.
 */
@Injectable()
export class GeocodeService {
  private readonly logger = new Logger(GeocodeService.name);
  private readonly apiBrasil: AxiosInstance;

  constructor(
    private readonly repo: SankhyaRepository,
    private readonly prisma: PrismaService,
  ) {
    this.apiBrasil = axios.create({
      baseURL: process.env.APIBRASIL_URL ?? '',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.APIBRASIL_TOKEN ?? ''}`,
      },
      timeout: 20_000,
    });
  }

  async doCliente(codparc: number): Promise<Coordenada | null> {
    const parceiro = await this.repo.findEnderecoByCodparc(codparc);
    if (!parceiro) return null;

    const doCadastro = this.doCadastro(parceiro);

    if (doCadastro) {
      return { ...doCadastro, origem: 'cadastro' };
    }

    if (process.env.GOOGLE_GEOCODING_KEY?.trim()) {
      const google = await this.viaGoogle(parceiro);

      // `null` é resposta do Google (não achou ou só achou a cidade): não
      // adianta perguntar o CEP à APIBrasil, que erra mais. Só a falha de
      // rede/cota cai para ela.
      if (google !== 'falhou') {
        return google ? { ...google, origem: 'google' } : null;
      }
    }

    const daApiBrasil = await this.viaApiBrasil(parceiro);

    return daApiBrasil
      ? { ...daApiBrasil, origem: 'apibrasil' }
      : null;
  }

  /**
   * `LATITUDE` é VARCHAR no ERP e vem com vírgula decimal ('-18,4128828').
   * '0' é o valor de quem nunca preencheu, não a linha do Equador.
   */
  private doCadastro(parceiro: ParceiroEndereco) {
    const numero = (valor: string | null) => {
      const limpo = valor?.trim().replace(',', '.');
      if (!limpo) return null;

      const n = Number(limpo);
      return Number.isFinite(n) && n !== 0 ? n : null;
    };

    const latitude = numero(parceiro.latitude);
    const longitude = numero(parceiro.longitude);

    return latitude !== null && longitude !== null
      ? { latitude, longitude }
      : null;
  }

  /**
   * Endereço completo -> coordenada pelo Google. Toda chamada conta na cota
   * (até a que não acha nada), por isso o contador sobe antes da resposta.
   */
  private async viaGoogle(
    parceiro: ParceiroEndereco,
  ): Promise<{ latitude: number; longitude: number } | null | 'falhou'> {
    const endereco = this.enderecoCompleto(parceiro);
    if (!endereco) return null;

    await this.contarUsoGoogle();

    try {
      const { data } = await axios.get(
        'https://maps.googleapis.com/maps/api/geocode/json',
        {
          params: {
            address: endereco,
            components: 'country:BR',
            language: 'pt-BR',
            region: 'br',
            key: process.env.GOOGLE_GEOCODING_KEY!.trim(),
          },
          timeout: 10_000,
        },
      );

      if (data?.status === 'ZERO_RESULTS') return null;

      if (data?.status !== 'OK') {
        this.logger.warn(
          `Google Geocoding respondeu ${data?.status}: ${data?.error_message ?? ''}`,
        );
        return 'falhou';
      }

      const r = data.results?.[0];
      if (!PRECISAO_GOOGLE.has(r?.geometry?.location_type)) return null;

      return {
        latitude: Number(r.geometry.location.lat),
        longitude: Number(r.geometry.location.lng),
      };
    } catch (erro: any) {
      this.logger.warn(`Google Geocoding falhou: ${erro?.message}`);
      return 'falhou';
    }
  }

  /** "Rua L 9, 156, Papillon Park, Aparecida de Goiania - GO, 74950110". */
  private enderecoCompleto(p: ParceiroEndereco): string | null {
    const rua = [p.tipo, p.logradouro].filter((v) => v?.trim()).join(' ').trim();
    if (!p.logradouro?.trim() || !p.cidade?.trim()) return null;

    const numero = p.numend?.trim();
    const comNumero =
      numero && !/^s\/?n$/i.test(numero) ? `${rua}, ${numero}` : rua;

    return [comNumero, p.bairro, `${p.cidade} - ${p.uf ?? ''}`, p.cep]
      .map((v) => v?.trim())
      .filter(Boolean)
      .join(', ');
  }

  /** +1 no contador do mês, numa só instrução (dois check-ins juntos não se perdem). */
  private async contarUsoGoogle() {
    try {
      await this.prisma.$executeRaw`
        insert into settings (chave, valor, updated_at)
        values (${chaveUsoGoogleGeocoding()}, '1', now())
        on conflict (chave) do update
          set valor = (coalesce(settings.valor, '0')::int + 1)::text,
              updated_at = now()`;
    } catch (erro: any) {
      // Contador é aviso, não trava: o check-in segue mesmo sem contar.
      this.logger.warn(`Não contou o uso do Google: ${erro?.message}`);
    }
  }

  /** CEP -> coordenada pela APIBrasil, que a casa já paga. */
  private async viaApiBrasil(parceiro: ParceiroEndereco) {
    const cep = parceiro.cep?.replace(/\D/g, '');
    if (!cep || cep.length !== 8) return null;

    if (!process.env.APIBRASIL_TOKEN) {
      this.logger.warn('APIBRASIL_TOKEN não configurado.');
      return null;
    }

    try {
      const { data } = await this.apiBrasil.post(
        '/api/v2/consulta/cep/credits',
        { tipo: 'cep', cep, homolog: false },
      );

      // A coordenada vem em `data.cep`, não na raiz — medido nos CEPs
      // 13054353 e 74453230. Lendo da raiz, `latitude` era sempre undefined
      // e todo cliente virava "sem coordenada", em silêncio.
      const corpo = data?.data?.cep ?? data?.response?.cep ?? data?.data ?? data;
      const latitude = this.numero(corpo?.latitude);
      const longitude = this.numero(corpo?.longitude);

      if (latitude === null || longitude === null) {
        this.logger.warn(
          `APIBrasil respondeu o CEP ${cep} sem coordenada: ` +
            `${JSON.stringify(corpo)?.slice(0, 200)}`,
        );
        return null;
      }

      return { latitude, longitude };
    } catch (erro: any) {
      this.logger.warn(`APIBrasil não resolveu o CEP ${cep}: ${erro?.message}`);
      return null;
    }
  }

  /** A APIBrasil devolve a coordenada como texto. */
  private numero(valor: unknown): number | null {
    if (valor === null || valor === undefined) return null;

    const n = Number(String(valor).replace(',', '.'));
    return Number.isFinite(n) && n !== 0 ? n : null;
  }
}

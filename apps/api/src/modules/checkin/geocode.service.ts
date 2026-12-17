import { Injectable, Logger, Optional } from '@nestjs/common';
import { ClientesErpService } from '../erp-gateway/clientes-erp.service';
import { CheckinStore } from './checkin.store';
import axios, { AxiosInstance } from 'axios';
import { PrismaService } from '../../prisma/prisma.service';
import { consultarGoogleGeocoding } from '../../common/utils/google-geocoding.util';
import { SettingsService } from '../settings/settings.service';
import {
  ParceiroEndereco,
  SankhyaRepository,
} from '../sankhya/sankhya.repository';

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
  origem: 'visitas' | 'cadastro' | 'google' | 'apibrasil';
};

/**
 * Resolve o endereço do cliente em coordenada, para o check-in ter contra o
 * que comparar.
 *
 *   0. O ponto das visitas: GPS de check-ins em 2+ dias diferentes a menos
 *      de 150 m um do outro. Vence o cadastro porque o cadastro erra (Viação
 *      Raissa: TGFPAR 11,8 km fora; as duas visitas, em dias diferentes,
 *      no mesmo ponto). A primeira visita a um cliente com cadastro errado
 *      ainda pede justificativa; da segunda em diante, não.
 *   1. `TGFPAR.LATITUDE/LONGITUDE` — quando alguém da casa preencheu. É o que
 *      o ERP considera verdade e sai de graça.
 *   2. Google Geocoding, pelo endereço completo — com a chave salva em
 *      Configurações → Google (ou `GOOGLE_GEOCODING_KEY` no `.env`).
 *      Medido contra o GPS de 490 clientes visitados 3+ vezes no mesmo ponto:
 *      mediana de 99 m (15 m quando o Google acha o telhado), contra ~1 km
 *      do centro de CEP.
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
    private readonly settings: SettingsService,
    private readonly checkins: CheckinStore,
    @Optional() private readonly clientesErp?: ClientesErpService,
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

  async doCliente(
    codparc: number,
    parceiroJaLido?: ParceiroEndereco,
  ): Promise<Coordenada | null> {
    const [parceiro, dasVisitas] = await Promise.all([
      parceiroJaLido !== undefined
        ? Promise.resolve(parceiroJaLido)
        : this.clientesErp?.emUso()
          ? this.clientesErp.endereco(codparc)
          : this.repo.findEnderecoByCodparc(codparc),
      this.dasVisitas(codparc),
    ]);
    if (!parceiro) return null;

    if (dasVisitas) {
      return { ...dasVisitas, origem: 'visitas' };
    }

    const doCadastro = this.doCadastro(parceiro);

    if (doCadastro) {
      return { ...doCadastro, origem: 'cadastro' };
    }

    const { chave: chaveGoogle } = await this.settings.chaveGoogleGeocoding();

    if (chaveGoogle) {
      const google = await this.viaGoogle(parceiro, chaveGoogle);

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
   * Maior grupo de visitas a até 150 m de uma delas, contando dias distintos
   * (duas no mesmo dia podem ser a mesma ida). Precisa de 2+ dias. Devolve a
   * mediana do grupo. Falha de consulta = segue sem ele.
   */
  private async dasVisitas(codparc: number) {
    let linhas: { lat: string | null; lng: string | null; dia: string | null }[];
    try {
      linhas = await this.checkins.gpsDasVisitas(codparc);
    } catch (error: any) {
      this.logger.warn(`GPS das visitas de ${codparc}: ${error?.message}`);
      return null;
    }

    const num = (v: string | null) => {
      const n = Number(v?.trim().replace(',', '.'));
      return Number.isFinite(n) && n !== 0 ? n : null;
    };
    const pontos = linhas
      .map((l) => ({ lat: num(l.lat), lng: num(l.lng), dia: l.dia }))
      .filter(
        (p): p is { lat: number; lng: number; dia: string } =>
          p.lat !== null && p.lng !== null && !!p.dia,
      );

    let melhor: typeof pontos = [];
    let melhorDias = 0;
    for (const centro of pontos) {
      const grupo = pontos.filter(
        (p) => metros(centro.lat, centro.lng, p.lat, p.lng) <= 150,
      );
      const dias = new Set(grupo.map((p) => p.dia)).size;
      if (dias > melhorDias) {
        melhor = grupo;
        melhorDias = dias;
      }
    }
    if (melhorDias < 2) return null;

    const mediana = (xs: number[]) => {
      const o = [...xs].sort((a, b) => a - b);
      const m = Math.floor(o.length / 2);
      return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2;
    };
    return {
      latitude: mediana(melhor.map((p) => p.lat)),
      longitude: mediana(melhor.map((p) => p.lng)),
    };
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
    chave: string,
  ): Promise<{ latitude: number; longitude: number } | null | 'falhou'> {
    const endereco = this.enderecoCompleto(parceiro);
    if (!endereco) return null;

    try {
      const data = await consultarGoogleGeocoding(this.prisma, chave, endereco);

      if (data?.status === 'ZERO_RESULTS') return null;

      if (data?.status !== 'OK') {
        this.logger.warn(
          `Google Geocoding respondeu ${data?.status}: ${data?.error_message ?? ''}`,
        );
        return 'falhou';
      }

      const r = data.results?.[0];
      const tipo = r?.geometry?.location_type;
      const ponto = r?.geometry?.location;
      if (!tipo || !PRECISAO_GOOGLE.has(tipo) || !ponto) return null;

      return { latitude: Number(ponto.lat), longitude: Number(ponto.lng) };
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

/** Distância em metros (haversine). */
function metros(lat1: number, lng1: number, lat2: number, lng2: number) {
  const rad = (g: number) => (g * Math.PI) / 180;
  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(a));
}

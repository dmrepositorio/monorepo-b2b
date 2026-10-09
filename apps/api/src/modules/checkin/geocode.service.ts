import { Injectable, Logger } from '@nestjs/common';
import axios, { AxiosInstance } from 'axios';
import {
  ParceiroEndereco,
  SankhyaRepository,
} from '../sankhya/sankhya.repository';

/** Coordenada do endereço do cliente, com a procedência. */
export type Coordenada = {
  latitude: number;
  longitude: number;
  origem: 'cadastro' | 'apibrasil';
};

/**
 * Resolve o endereço do cliente em coordenada, para o check-in ter contra o
 * que comparar.
 *
 *   1. `TGFPAR.LATITUDE/LONGITUDE` — quando alguém da casa preencheu. É o que
 *      o ERP considera verdade e sai de graça.
 *   2. APIBrasil, pelo CEP (`/api/v2/consulta/cep/credits`, R$ 0,04).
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

  constructor(private readonly repo: SankhyaRepository) {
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

import { HttpException, Injectable, Logger } from '@nestjs/common';
import axios, { AxiosInstance } from 'axios';

/**
 * Consulta de placa na APIBrasil.
 *
 * Cada chamada custa saldo real (R$ 0,10 na contratação atual), então o
 * resultado é cacheado em memória: a mesma placa consultada duas vezes na
 * montagem de um pedido não cobra duas vezes.
 */
@Injectable()
export class PlateService {
  private readonly logger = new Logger(PlateService.name);
  private readonly http: AxiosInstance;
  private readonly cache = new Map<string, { at: number; data: any }>();
  private readonly TTL = 24 * 60 * 60 * 1000;

  constructor() {
    this.http = axios.create({
      baseURL: process.env.APIBRASIL_URL ?? '',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.APIBRASIL_TOKEN ?? ''}`,
      },
      timeout: 120_000,
    });
  }

  async lookup(placa: string) {
    const limpa = placa.toUpperCase().replace(/[^A-Z0-9]/g, '');

    if (limpa.length !== 7) {
      throw new HttpException({ placa: ['Placa deve ter 7 caracteres'] }, 412);
    }

    // O cache guarda a resposta crua, não a formatada: assim dá para corrigir
    // o mapeamento sem gastar consulta de novo.
    const cached = this.cache.get(limpa);
    if (cached && Date.now() - cached.at < this.TTL) {
      return { ...this.format(limpa, cached.data), cache: true };
    }

    if (!process.env.APIBRASIL_TOKEN) {
      throw new HttpException('Consulta de placa não configurada.', 503);
    }

    const bruto = await this.consultar(limpa);
    this.cache.set(limpa, { at: Date.now(), data: bruto });

    return this.format(limpa, bruto);
  }

  private async consultar(placa: string) {
    try {
      const { data } = await this.http.post(
        '/api/v2/consulta/veiculos/credits',
        { tipo: 'fipe-chassi', placa, homolog: false },
      );
      return data;
    } catch (error: any) {
      const detalhe = error?.response?.data;
      this.logger.error(
        `APIBrasil falhou para ${placa}: ${JSON.stringify(detalhe ?? error?.message).slice(0, 300)}`,
      );
      throw new HttpException(
        detalhe?.message ?? 'Não foi possível consultar a placa.',
        error?.response?.status === 404 ? 404 : 502,
      );
    }
  }

  /**
   * A resposta traz `resultados[]` com uma entrada por versão do veículo, e a
   * marcada com `principal` é a que vale. Todas repetem chassi, ano e cor.
   */
  private format(placa: string, bruto: any) {
    const corpo = bruto?.response ?? bruto?.data ?? bruto ?? {};
    const lista: any[] = Array.isArray(corpo?.resultados) ? corpo.resultados : [];
    const veiculo = lista.find((r) => r?.principal) ?? lista[0] ?? corpo;

    const marcaBruta = veiculo?.marca ?? null;
    const modeloBruto = veiculo?.modelo ?? null;

    return {
      placa,
      // Normalizados para o catálogo de peças, que espera "Volkswagen"/"Gol".
      marca: this.normalizaMarca(marcaBruta),
      modelo: this.normalizaModelo(modeloBruto),
      ano: veiculo?.anoModelo ? String(veiculo.anoModelo) : null,
      chassi: veiculo?.chassi ?? null,
      cor: veiculo?.cor ?? null,
      combustivel: veiculo?.combustivel ?? null,
      // Como vieram da APIBrasil, para conferência na tela.
      marca_origem: marcaBruta,
      modelo_origem: modeloBruto,
      cache: false,
    };
  }

  /** "VW - VolksWagen" -> "Volkswagen". */
  private normalizaMarca(marca?: string | null) {
    if (!marca) return null;

    const depoisDoTraco = marca.includes(' - ')
      ? marca.split(' - ').pop()!
      : marca;

    return this.capitaliza(depoisDoTraco.trim());
  }

  /**
   * "Santana CS/CD/CG" -> "Santana".
   *
   * O catálogo busca por nome de modelo; mandar a versão inteira não acha
   * nada. Fica o primeiro termo, que é o modelo de fato.
   */
  private normalizaModelo(modelo?: string | null) {
    if (!modelo) return null;

    const primeiro = modelo.split(/[\s/]+/).filter(Boolean)[0];

    return primeiro ? this.capitaliza(primeiro) : null;
  }

  private capitaliza(texto: string) {
    return texto
      .toLowerCase()
      .replace(/(^|[\s-])([a-zà-ú])/g, (_, sep, letra) => sep + letra.toUpperCase());
  }
}

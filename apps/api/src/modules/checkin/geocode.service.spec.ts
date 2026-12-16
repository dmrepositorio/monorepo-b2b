import 'reflect-metadata';
import { GatewayTimeoutException, Logger } from '@nestjs/common';
import { GeocodeService } from './geocode.service';
import type { ParceiroEndereco } from '../sankhya/sankhya.repository';

function criarParceiro(overrides: Partial<ParceiroEndereco> = {}): ParceiroEndereco {
  return {
    codparc: 1001,
    nomeparc: 'AUTO PECAS EXEMPLO',
    latitude: '-16,6868912',
    longitude: '-49,2647943',
    tipo: 'RUA',
    logradouro: 'EXEMPLO',
    numend: '100',
    bairro: 'CENTRO',
    cidade: 'GOIANIA',
    uf: 'GO',
    cep: '74000000',
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('GeocodeService (B2B-41)', () => {
  const checkins = { gpsDasVisitas: jest.fn() };
  const repo = {
    findEnderecoByCodparc: jest.fn(),
  };
  const prisma = {};
  const settings = {
    chaveGoogleGeocoding: jest.fn(async () => ({ chave: null })),
  };

  let service: GeocodeService;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    service = new GeocodeService(repo as any, prisma as any, settings as any, checkins as any);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('paraleliza findEnderecoByCodparc e gpsDasVisitas quando o parceiro não foi pré-lido', async () => {
    const dEndereco = deferred<ParceiroEndereco | null>();
    const dVisitas = deferred<{ lat: string | null; lng: string | null; dia: string | null }[]>();

    repo.findEnderecoByCodparc.mockReturnValueOnce(dEndereco.promise);
    checkins.gpsDasVisitas.mockReturnValueOnce(dVisitas.promise);

    const promessa = service.doCliente(1001);

    // Ambas as consultas ao ERP precisam ter sido disparadas antes de qualquer uma responder.
    expect(repo.findEnderecoByCodparc).toHaveBeenCalledWith(1001);
    expect(checkins.gpsDasVisitas).toHaveBeenCalledWith(1001);

    dEndereco.resolve(criarParceiro());
    dVisitas.resolve([
      { lat: '-16.7000', lng: '-49.2500', dia: '2026-12-01' },
      { lat: '-16.7001', lng: '-49.2501', dia: '2026-12-02' },
    ]);

    const resultado = await promessa;
    expect(resultado).toEqual({
      latitude: expect.closeTo(-16.70005, 5),
      longitude: expect.closeTo(-49.25005, 5),
      origem: 'visitas',
    });
  });

  it('reaproveita parceiroJaLido sem consultar findEnderecoByCodparc novamente', async () => {
    checkins.gpsDasVisitas.mockResolvedValueOnce([]);

    const resultado = await service.doCliente(1001, criarParceiro());

    expect(repo.findEnderecoByCodparc).not.toHaveBeenCalled();
    expect(checkins.gpsDasVisitas).toHaveBeenCalledTimes(1);
    expect(checkins.gpsDasVisitas).toHaveBeenCalledWith(1001);
    expect(resultado).toEqual({
      latitude: -16.6868912,
      longitude: -49.2647943,
      origem: 'cadastro',
    });
  });

  it('NÃO cacheia endereço nem coordenada entre check-ins (respeita geocode.service.ts:46-47)', async () => {
    checkins.gpsDasVisitas.mockResolvedValue([]);
    repo.findEnderecoByCodparc
      .mockResolvedValueOnce(criarParceiro({ latitude: '-16,6800', longitude: '-49,2600' }))
      .mockResolvedValueOnce(criarParceiro({ latitude: '-16,7100', longitude: '-49,2900' }));

    const primeira = await service.doCliente(1001);
    const segunda = await service.doCliente(1001);

    expect(repo.findEnderecoByCodparc).toHaveBeenCalledTimes(2);
    expect(checkins.gpsDasVisitas).toHaveBeenCalledTimes(2);
    expect(primeira).toEqual({ latitude: -16.68, longitude: -49.26, origem: 'cadastro' });
    expect(segunda).toEqual({ latitude: -16.71, longitude: -49.29, origem: 'cadastro' });
  });

  it('retorna null se o parceiro não existe, mesmo quando gpsDasVisitas retorna visitas', async () => {
    repo.findEnderecoByCodparc.mockResolvedValueOnce(null);
    checkins.gpsDasVisitas.mockResolvedValueOnce([
      { lat: '-16.7000', lng: '-49.2500', dia: '2026-12-01' },
      { lat: '-16.7001', lng: '-49.2501', dia: '2026-12-02' },
    ]);

    expect(await service.doCliente(9999)).toBeNull();
  });

  it('faz fallback para o cadastro se gpsDasVisitas estourar GatewayTimeoutException', async () => {
    repo.findEnderecoByCodparc.mockResolvedValueOnce(criarParceiro());
    checkins.gpsDasVisitas.mockRejectedValueOnce(
      new GatewayTimeoutException(
        'O ERP demorou demais para responder. Tente novamente em instantes.',
      ),
    );

    const resultado = await service.doCliente(1001);

    expect(resultado).toEqual({
      latitude: -16.6868912,
      longitude: -49.2647943,
      origem: 'cadastro',
    });
  });

  it('propaga GatewayTimeoutException quando findEnderecoByCodparc falha por timeout', async () => {
    const timeout = new GatewayTimeoutException(
      'O ERP demorou demais para responder. Tente novamente em instantes.',
    );
    repo.findEnderecoByCodparc.mockRejectedValueOnce(timeout);
    checkins.gpsDasVisitas.mockResolvedValueOnce([]);

    await expect(service.doCliente(1001)).rejects.toBe(timeout);
  });
});

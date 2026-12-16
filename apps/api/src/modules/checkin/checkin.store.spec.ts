import { Prisma } from '@prisma/client';
import { CheckinStore, inicioDoDia, isoLocal } from './checkin.store';

const linha = (over: Record<string, unknown> = {}) => ({
  codchk: 1200,
  codparc: 2001,
  nomeparc: 'AUTO PECAS',
  cliente_cnpj: '01735711000177',
  codvend: 9,
  nomevend: 'OTAVIO',
  registrado_em: new Date('2026-12-15T13:05:09Z'),
  latitude: new Prisma.Decimal('-16.6869000'),
  longitude: new Prisma.Decimal('-49.2648000'),
  latitude_cliente: null,
  longitude_cliente: null,
  distancia_metros: 1234,
  justificativa: 'cadastro errado',
  created_at: new Date(),
  ...over,
});

describe('CheckinStore (#16)', () => {
  const prisma = {
    checkins: {
      create: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      groupBy: jest.fn(),
    },
  };
  const store = new CheckinStore(prisma as any);

  beforeEach(() => jest.clearAllMocks());

  it('hora local de parede, sem deslocamento, no fuso de São Paulo', () => {
    expect(isoLocal(new Date('2026-12-15T13:05:09Z'))).toBe('2026-12-15T10:05:09');
    expect(isoLocal(new Date('2026-12-16T02:30:00Z'))).toBe('2026-12-15T23:30:00');
  });

  it('meia-noite local vira 03:00 UTC, e o dia seguinte para o "até"', () => {
    expect(inicioDoDia('2026-12-15').toISOString()).toBe('2026-12-15T03:00:00.000Z');
    expect(inicioDoDia('2026-12-31', 1).toISOString()).toBe('2027-01-01T03:00:00.000Z');
  });

  it('devolve no formato antigo do ERP: texto nas coordenadas e distância em km', async () => {
    prisma.checkins.findMany.mockResolvedValueOnce([linha()]);

    const [c] = await store.doVendedor(9, 5);

    expect(prisma.checkins.findMany).toHaveBeenCalledWith({
      where: { codvend: 9 },
      orderBy: [{ registrado_em: 'desc' }, { codchk: 'desc' }],
      take: 5,
    });
    expect(c).toEqual({
      codchk: 1200,
      dhchk: '2026-12-15T10:05:09',
      codparc: 2001,
      codvend: 9,
      numlat: '-16.6869',
      numlong: '-49.2648',
      numlatparc: null,
      numlongparc: null,
      distancia: 1.234,
      justif: 'cadastro errado',
      nomeparc: 'AUTO PECAS',
      nomevend: 'OTAVIO',
    });
  });

  it('filtros do painel: período no fuso local, cliente por nome, código ou CNPJ e vendedor', async () => {
    prisma.checkins.count.mockResolvedValueOnce(1);
    prisma.checkins.findMany.mockResolvedValueOnce([linha()]);

    const r = await store.pagina({
      de: '2026-12-01',
      ate: '2026-12-15',
      cliente: '1735711',
      vendedor: '9',
      page: 2,
      limit: 20,
    });

    expect(r.total).toBe(1);
    const args = prisma.checkins.findMany.mock.calls[0][0];
    expect(args.skip).toBe(20);
    expect(args.take).toBe(20);
    expect(args.where).toEqual({
      AND: [
        {
          registrado_em: {
            gte: new Date('2026-12-01T03:00:00Z'),
            lt: new Date('2026-12-16T03:00:00Z'),
          },
        },
        {
          OR: [
            { nomeparc: { contains: '1735711', mode: 'insensitive' } },
            { codparc: 1735711 },
            { cliente_cnpj: { contains: '1735711' } },
          ],
        },
        {
          OR: [{ nomevend: { contains: '9', mode: 'insensitive' } }, { codvend: 9 }],
        },
      ],
    });
    expect(prisma.checkins.count).toHaveBeenCalledWith({ where: args.where });
  });

  it('data mal formada no filtro é ignorada', async () => {
    prisma.checkins.findMany.mockResolvedValueOnce([]);
    await store.todos({ de: '15/12/2026' });
    expect(prisma.checkins.findMany.mock.calls[0][0].where).toEqual({});
  });

  it('último check-in por cliente e GPS das visitas', async () => {
    prisma.checkins.groupBy.mockResolvedValueOnce([
      { codparc: 2001, _max: { registrado_em: new Date('2026-12-15T13:05:09Z') } },
      { codparc: 2002, _max: { registrado_em: null } },
    ]);
    const mapa = await store.ultimoPorCliente(9);
    expect([...mapa.keys()]).toEqual([2001]);

    prisma.checkins.findMany.mockResolvedValueOnce([linha()]);
    expect(await store.gpsDasVisitas(2001)).toEqual([
      { lat: '-16.6869', lng: '-49.2648', dia: '2026-12-15' },
    ]);
  });
});

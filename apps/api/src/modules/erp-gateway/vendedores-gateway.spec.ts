import { _reiniciarGatewayParaTeste, definirGateway } from './gateway-config.store';
import { GatewayError } from './gateway.client';
import {
  ERRO_TIPO,
  formatarModifiedSince,
  UsuarioGw,
  VENDEDORES_GW,
  VendedorGw,
  VendedoresGatewayService,
} from './vendedores-gateway.service';

const ORIGEM = 'sandbox:id-1';

/** Prisma em memória: só o que o serviço usa. */
function fakePrisma() {
  const vend = new Map<number, any>();
  const chaves = new Map<string, string>();
  const casa = (l: any, w: any = {}) =>
    Object.entries(w).every(([k, v]: [string, any]) => {
      if (k === 'OR') return true;
      if (v && typeof v === 'object' && 'notIn' in v) return !v.notIn.includes(l[k]);
      if (v && typeof v === 'object' && 'not' in v) return v.not === null ? l[k] != null : l[k] !== v.not;
      return l[k] === v;
    });
  return {
    vend,
    chaves,
    erp_vendedores: {
      upsert: jest.fn(async ({ where, create, update }: any) => {
        const atual = vend.get(where.codvend);
        vend.set(where.codvend, atual ? { ...atual, ...update } : { ...create });
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const l of vend.values()) if (casa(l, where)) (Object.assign(l, data), count++);
        return { count };
      }),
      deleteMany: jest.fn(async ({ where }: any) => {
        for (const [k, l] of [...vend]) if (casa(l, where)) vend.delete(k);
      }),
      findMany: jest.fn(async ({ where }: any) => [...vend.values()].filter((l) => casa(l, where))),
      count: jest.fn(async ({ where }: any) => [...vend.values()].filter((l) => casa(l, where)).length),
    },
    settings: {
      findMany: jest.fn(async ({ where }: any) =>
        where.chave.in.filter((c: string) => chaves.has(c)).map((c: string) => ({ chave: c, valor: chaves.get(c) })),
      ),
      findUnique: jest.fn(async ({ where }: any) =>
        chaves.has(where.chave) ? { chave: where.chave, valor: chaves.get(where.chave) } : null,
      ),
      upsert: jest.fn(async ({ where, create }: any) => void chaves.set(where.chave, create.valor)),
    },
  };
}

const erro400 = () => new GatewayError(400, 'INVALID_REQUEST', null, 'Ocorreu um erro inesperado!');
const erro404 = () => new GatewayError(404, 'RESOURCE_NOT_FOUND', null, 'x');

const v = (cod: number, extra: Partial<VendedorGw> = {}): VendedorGw => ({
  codigoVendedor: cod,
  nome: `VEND${cod}`,
  ativo: true,
  tipo: 4,
  email: '',
  codigoEmpresa: 1,
  nomeEmpresa: 'EMPRESA TESTE',
  ...extra,
});
const u = (codusu: number, codvend: number): UsuarioGw => ({
  codigoUsuario: codusu,
  nome: `USU${codusu}`,
  email: `u${codusu}@exemplo.test`,
  codigoEmpresa: 1,
  nomeEmpresa: 'EMPRESA TESTE',
  codigoVendedor: codvend,
  nomeVendedor: `VEND${codvend}`,
});

type Rotas = {
  lista?: (q: any) => VendedorGw[] | Error;
  usuarios?: UsuarioGw[];
  um?: Record<number, VendedorGw | Error>;
};

function montar(rotas: Rotas) {
  const prisma = fakePrisma();
  const chamadas: { caminho: string; query?: any }[] = [];
  const gateway: any = {
    async *paginar(caminho: string, _chave: string, query: any = {}) {
      chamadas.push({ caminho, query });
      if (caminho === '/v1/usuarios') {
        if (rotas.usuarios?.length) yield rotas.usuarios;
        return;
      }
      const r = rotas.lista?.(query) ?? [];
      if (r instanceof Error) throw r;
      if (r.length) yield r;
    },
    async get(caminho: string) {
      chamadas.push({ caminho });
      const cod = Number(caminho.split('/').pop());
      const r = rotas.um?.[cod];
      if (!r) throw erro404();
      if (r instanceof Error) throw r;
      return { vendedores: r };
    },
  };
  const svc = new VendedoresGatewayService(prisma as any, gateway);
  return { svc, prisma, chamadas };
}

beforeEach(() => {
  _reiniciarGatewayParaTeste();
  definirGateway({ ambiente: 'sandbox', clientId: 'id-1', clientSecret: 's', xToken: 't' });
});

describe('formatarModifiedSince', () => {
  it('usa DD/MM/AAAA HH:MM na hora do ERP', () => {
    expect(formatarModifiedSince(new Date('2026-12-15T13:07:00Z'), 'America/Sao_Paulo')).toBe(
      '15/12/2026 10:07',
    );
  });
});

describe('VendedoresGatewayService', () => {
  it('carga completa pela lista quando o Gateway aceita, com o usuário ligado', async () => {
    const { svc, prisma } = montar({
      lista: () => [v(9), v(330, { ativo: false }), v(0)],
      usuarios: [u(100, 9)],
    });
    const s = await svc.sincronizar();
    expect(s).toMatchObject({ tipo: 'completa', caminho: 'lista', lidos: 2, ilegiveis: 0, erro: null });
    expect(prisma.vend.get(9)).toMatchObject({ origem: ORIGEM, nome: 'VEND9', ativo: true, codusu: 100 });
    expect(prisma.vend.get(330)).toMatchObject({ ativo: false, codusu: null });
    expect(prisma.vend.has(0)).toBe(false);
    expect(prisma.chaves.get(VENDEDORES_GW.origem)).toBe(ORIGEM);
  });

  it('lista com 400: busca um a um pelos usuários e marca quem o Gateway não devolve', async () => {
    const { svc, prisma, chamadas } = montar({
      lista: () => erro400(),
      usuarios: [u(100, 9), u(101, 362), u(102, 9)],
      um: { 9: v(9), 362: erro400() },
    });
    const s = await svc.sincronizar();
    expect(s).toMatchObject({ caminho: 'usuarios', lidos: 2, ilegiveis: 1 });
    expect(prisma.vend.get(9)).toMatchObject({ erro_leitura: null, codusu: 100 });
    expect(prisma.vend.get(362)).toMatchObject({
      nome: 'VEND362',
      ativo: false,
      erro_leitura: ERRO_TIPO,
      codusu: 101,
    });
    expect(chamadas.filter((c) => c.caminho.startsWith('/v1/vendedores/'))).toHaveLength(2);
  });

  it('marca como removido quem sumiu do ERP e apaga o espelho de outro Gateway', async () => {
    const { svc, prisma } = montar({ lista: () => [v(9)] });
    prisma.vend.set(50, { codvend: 50, origem: ORIGEM, nome: 'X', removido_no_erp: false });
    prisma.vend.set(60, { codvend: 60, origem: 'producao:outro', nome: 'Y', removido_no_erp: false });
    const s = await svc.sincronizar();
    expect(s.removidos).toBe(1);
    expect(prisma.vend.get(50)?.removido_no_erp).toBe(true);
    expect(prisma.vend.has(60)).toBe(false);
  });

  it('no caminho um a um, também relê quem já era conhecido (sem usuário)', async () => {
    const { svc, prisma } = montar({ lista: () => erro400(), usuarios: [], um: { 77: v(77, { nome: 'NOVO NOME' }) } });
    prisma.vend.set(77, { codvend: 77, origem: ORIGEM, nome: 'ANTIGO', removido_no_erp: false });
    await svc.sincronizar();
    expect(prisma.vend.get(77)).toMatchObject({ nome: 'NOVO NOME', removido_no_erp: false });
  });

  it('erro diferente de 400/404 no um a um aborta sem marcar ninguém como removido', async () => {
    const { svc, prisma } = montar({
      lista: () => erro400(),
      usuarios: [u(100, 9)],
      um: { 9: new GatewayError(503, null, null, 'fora do ar') },
    });
    prisma.vend.set(9, { codvend: 9, origem: ORIGEM, nome: 'VEND9', removido_no_erp: false });
    await expect(svc.sincronizar()).rejects.toThrow('fora do ar');
    expect(prisma.vend.get(9)?.removido_no_erp).toBe(false);
    expect(JSON.parse(prisma.chaves.get(VENDEDORES_GW.ultima)!)).toMatchObject({ erro: 'fora do ar' });
  });

  it('depois da completa, a rodada seguinte busca só as alterações e mantém o usuário ligado', async () => {
    let modifiedSince: string | undefined;
    const { svc, prisma } = montar({
      lista: (q) => {
        if (!q.modifiedSince) return [v(9)];
        modifiedSince = q.modifiedSince;
        return [v(9, { nome: 'RENOMEADO' }), v(400)];
      },
      usuarios: [u(100, 9)],
    });
    await svc.sincronizar();
    const s = await svc.sincronizar();
    expect(s).toMatchObject({ tipo: 'alteracoes', caminho: 'lista', lidos: 2 });
    expect(modifiedSince).toMatch(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);
    expect(prisma.vend.get(9)).toMatchObject({ nome: 'RENOMEADO', codusu: 100 });
    expect(prisma.vend.get(400)).toMatchObject({ nome: 'VEND400' });
  });

  it('alterações sem registros (404) não mexem em nada', async () => {
    const { svc, prisma } = montar({ lista: (q) => (q.modifiedSince ? [] : [v(9)]) });
    await svc.sincronizar();
    prisma.erp_vendedores.upsert.mockClear();
    const s = await svc.sincronizar();
    expect(s).toMatchObject({ tipo: 'alteracoes', lidos: 0 });
    expect(prisma.erp_vendedores.upsert).not.toHaveBeenCalled();
  });

  it('alterações com 400 caem na carga completa', async () => {
    const { svc } = montar({
      lista: (q) => (q.modifiedSince ? erro400() : [v(9)]),
    });
    await svc.sincronizar();
    const s = await svc.sincronizar();
    expect(s).toMatchObject({ tipo: 'completa', caminho: 'lista', lidos: 1 });
  });

  it('outro Gateway ou completa vencida forçam a carga completa', async () => {
    const { svc, prisma } = montar({ lista: () => [v(9)] });
    await svc.sincronizar();
    prisma.chaves.set(VENDEDORES_GW.completa, new Date(Date.now() - 25 * 3600_000).toISOString());
    expect((await svc.sincronizar()).tipo).toBe('completa');
    definirGateway({ ambiente: 'producao', clientId: 'id-2', clientSecret: 's', xToken: 't' });
    expect((await svc.sincronizar()).tipo).toBe('completa');
  });

  it('sem Gateway configurado não roda e o botão avisa', async () => {
    _reiniciarGatewayParaTeste();
    const { svc } = montar({});
    await expect(svc.sincronizar()).rejects.toThrow('não configurada');
    await expect(svc.iniciar()).rejects.toThrow('Configure a API Gateway');
  });

  it('rodadas simultâneas viram uma só', async () => {
    const { svc, chamadas } = montar({ lista: () => [v(9)] });
    const [a, b] = await Promise.all([svc.sincronizar(), svc.sincronizar()]);
    expect(a).toBe(b);
    expect(chamadas.filter((c) => c.caminho === '/v1/usuarios')).toHaveLength(1);
  });
});

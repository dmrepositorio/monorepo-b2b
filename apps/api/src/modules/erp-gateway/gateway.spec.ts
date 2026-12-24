import { BadRequestException } from '@nestjs/common';
import { _reiniciarErpParaTeste } from '../erp/erp-config.store';
import {
  _reiniciarGatewayParaTeste,
  configGateway,
  definirGateway,
  notaModeloGateway,
} from './gateway-config.store';
import { GatewayClient, GatewayError } from './gateway.client';
import { GATEWAY, GatewayPainelService } from './gateway-painel.service';

const CFG = {
  ambiente: 'sandbox' as const,
  clientId: 'id-1',
  clientSecret: 'segredo-1',
  xToken: 'xt-1',
};

function json(status: number, corpo: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

const TOKEN_OK = () => json(200, { access_token: 'tok-1', expires_in: 300, token_type: 'Bearer' });

/** Cliente com fetch roteado: /authenticate → `auth`, o resto → fila `respostas`. */
function montarCliente(respostas: (() => Response)[], auth: () => Response = TOKEN_OK) {
  const c = new GatewayClient();
  const chamadas: { url: string; init: RequestInit }[] = [];
  c.fetch = jest.fn(async (url: any, init: any) => {
    chamadas.push({ url: String(url), init });
    if (String(url).endsWith('/authenticate')) return auth();
    const r = respostas.shift();
    if (!r) throw new Error('sem resposta programada');
    return r();
  }) as any;
  c.dormir = jest.fn(async () => {});
  let t = 1_000_000;
  c.agora = () => t;
  return { c, chamadas, avancar: (ms: number) => (t += ms) };
}

beforeEach(() => {
  _reiniciarGatewayParaTeste();
  _reiniciarErpParaTeste();
});

describe('GatewayClient', () => {
  beforeEach(() => definirGateway({ ...CFG }));

  it('autentica com client_credentials e X-Token, e manda o Bearer', async () => {
    const { c, chamadas } = montarCliente([() => json(200, { ok: 1 })]);
    await c.get('/v1/empresas');
    const [auth, get] = chamadas;
    expect(auth.url).toBe('https://api.sandbox.sankhya.com.br/authenticate');
    expect((auth.init.headers as any)['X-Token']).toBe('xt-1');
    expect(String(auth.init.body)).toContain('grant_type=client_credentials');
    expect(String(auth.init.body)).toContain('client_id=id-1');
    expect((get.init.headers as any).Authorization).toBe('Bearer tok-1');
  });

  it('reaproveita o token até perto de vencer e só faz um login por vez', async () => {
    const { c, chamadas, avancar } = montarCliente([
      () => json(200, {}),
      () => json(200, {}),
      () => json(200, {}),
      () => json(200, {}),
    ]);
    await Promise.all([c.get('/a'), c.get('/b'), c.get('/c')]);
    expect(chamadas.filter((x) => x.url.endsWith('/authenticate'))).toHaveLength(1);
    avancar(280_000); // passou de 300 s − 30 s de margem
    await c.get('/d');
    expect(chamadas.filter((x) => x.url.endsWith('/authenticate'))).toHaveLength(2);
  });

  it('em 401 descarta o token e tenta de novo uma vez', async () => {
    const { c, chamadas } = montarCliente([
      () => json(401, { error: 'expirado' }),
      () => json(200, { ok: true }),
    ]);
    await expect(c.get('/v1/x')).resolves.toEqual({ ok: true });
    expect(chamadas.filter((x) => x.url.endsWith('/authenticate'))).toHaveLength(2);
  });

  it('repete GET em 429 e 503, respeitando Retry-After', async () => {
    const { c } = montarCliente([
      () => json(429, {}, { 'retry-after': '3' }),
      () => json(503, {}),
      () => json(200, { ok: true }),
    ]);
    await expect(c.get('/v1/x')).resolves.toEqual({ ok: true });
    expect(c.dormir).toHaveBeenCalledWith(3000);
  });

  it('não repete POST em 503, para não duplicar pedido', async () => {
    const { c, chamadas } = montarCliente([() => json(503, {}), () => json(200, {})]);
    await expect(c.post('/v1/vendas/pedidos', {})).rejects.toBeInstanceOf(GatewayError);
    expect(chamadas.filter((x) => x.url.endsWith('/pedidos'))).toHaveLength(1);
  });

  it('lê o erro do Gateway (code e details)', async () => {
    const { c } = montarCliente([
      () =>
        json(400, {
          statusCode: 400,
          error: { code: 'BAD_REQUEST', message: 'x', details: 'Campos não informados: [notaModelo]' },
        }),
    ]);
    const e = (await c.post('/v1/vendas/pedidos', {}).catch((x) => x)) as GatewayError;
    expect(e).toBeInstanceOf(GatewayError);
    expect(e.codigo).toBe('BAD_REQUEST');
    expect(e.message).toContain('notaModelo');
  });

  it('lista sem registros (404 RESOURCE_NOT_FOUND) vira vazio', async () => {
    const { c } = montarCliente([
      () => json(404, { statusCode: 404, error: { code: 'RESOURCE_NOT_FOUND', message: 'x' } }),
    ]);
    await expect(c.listar('/v1/produtos', 'produtos')).resolves.toEqual({
      itens: [],
      temMais: false,
    });
  });

  it('lista com um único registro (objeto, não array) vira lista de um', async () => {
    const { c } = montarCliente([
      () =>
        json(200, {
          vendedores: { codigoVendedor: 381, nome: 'GABRIEL' },
          pagination: { page: '0', total: '1', hasMore: 'false' },
        }),
    ]);
    await expect(c.listar('/v1/vendedores', 'vendedores')).resolves.toEqual({
      itens: [{ codigoVendedor: 381, nome: 'GABRIEL' }],
      temMais: false,
    });
  });

  it('pagina a partir de 0 até hasMore "false"', async () => {
    const { c, chamadas } = montarCliente([
      () => json(200, { produtos: [{ id: 1 }], pagination: { hasMore: 'true' } }),
      () => json(200, { produtos: [{ id: 2 }], pagination: { hasMore: 'false' } }),
    ]);
    const todos: unknown[] = [];
    for await (const p of c.paginar('/v1/produtos', 'produtos', { modifiedSince: '01/12/2026 00:00' })) {
      todos.push(...p);
    }
    expect(todos).toEqual([{ id: 1 }, { id: 2 }]);
    const urls = chamadas.filter((x) => !x.url.endsWith('/authenticate')).map((x) => new URL(x.url));
    expect(urls.map((u) => u.searchParams.get('page'))).toEqual(['0', '1']);
    expect(urls[0].searchParams.get('modifiedSince')).toBe('01/12/2026 00:00');
  });

  const URL_SERVICO = '/gateway/v1/mge/service.sbr?serviceName=X';
  const CONCORRENCIA = 'O serviço foi cancelado por situação de concorrência.';

  it('serviço do ERP: repete a recusa por concorrência; outra recusa volta para quem chamou', async () => {
    const { c } = montarCliente([
      () => json(200, { status: '0', statusMessage: CONCORRENCIA }),
      () => json(200, { status: '1', responseBody: { n: 1 } }),
      () => json(200, { status: '0', statusMessage: 'Outro erro' }),
    ]);
    expect((await c.servico<any>(URL_SERVICO, { a: 1 })).responseBody.n).toBe(1);
    expect(await c.servico<any>(URL_SERVICO, { e: 1 })).toEqual({ status: '0', statusMessage: 'Outro erro' });
    expect(c.dormir).toHaveBeenCalledTimes(1);
  });

  it('serviço do ERP: leitura recusada é repetida uma vez só', async () => {
    const recusa = () => json(200, { status: '0', statusMessage: 'Falha passageira' });
    const { c } = montarCliente([
      recusa,
      () => json(200, { status: '1', responseBody: { n: 1 } }),
      recusa,
      recusa,
    ]);
    expect((await c.servico<any>(URL_SERVICO, { a: 1 }, { leitura: true })).status).toBe('1');
    expect((await c.servico<any>(URL_SERVICO, { b: 1 }, { leitura: true })).status).toBe('0');
  });

  it('serviço do ERP: falta de permissão não é repetida', async () => {
    const { c } = montarCliente([() => json(200, { status: '0', statusMessage: 'Não autorizado' })]);
    expect((await c.servico<any>(URL_SERVICO, { a: 1 }, { leitura: true })).status).toBe('0');
    expect(c.dormir).not.toHaveBeenCalled();
  });

  describe('vagas do serviço do ERP', () => {
    /** Cliente cujas chamadas só terminam quando o teste manda. */
    function controlado() {
      const { c } = montarCliente([]);
      const abertas: { corpo: any; fim: (erro?: Error) => void }[] = [];
      const ordem: any[] = [];
      jest.spyOn(c, 'consultar').mockImplementation((_u, corpo) => {
        ordem.push(corpo);
        return new Promise((ok, falha) =>
          abertas.push({ corpo, fim: (e) => (e ? falha(e) : ok({ status: '1' } as any)) }),
        );
      });
      const passo = () => new Promise((r) => setImmediate(r));
      return { c, abertas, ordem, passo };
    }

    it('diferentes rodam juntas até 4; idênticas, uma depois da outra', async () => {
      const { c, abertas, ordem, passo } = controlado();
      const todas = ['a', 'a', 'b', 'c', 'd', 'e'].map((x) => c.servico(URL_SERVICO, x));
      await passo();
      expect(ordem).toEqual(['a', 'b', 'c', 'd']);
      abertas[0].fim();
      await passo();
      expect(ordem.slice(4)).toEqual(['e']);
      for (let i = 1; i < 6; i++) {
        abertas[i].fim();
        await passo();
      }
      await Promise.all(todas);
      expect(ordem).toEqual(['a', 'b', 'c', 'd', 'e', 'a']);
    });

    it('leitura pesada usa 2 vagas e cede a vez à loja; erro solta a vaga', async () => {
      const { c, abertas, ordem, passo } = controlado();
      const pesadas = [1, 2, 3].map((x) => c.servico(URL_SERVICO, x, { fundo: true }));
      const falhou = expect(pesadas[0]).rejects.toThrow('caiu');
      const loja = ['a', 'b', 'c'].map((x) => c.servico(URL_SERVICO, x));
      await passo();
      expect(ordem).toEqual([1, 2, 'a', 'b']);
      abertas[0].fim(new Error('caiu'));
      await passo();
      expect(ordem.slice(4)).toEqual(['c']);
      for (let i = 1; i < 6; i++) {
        abertas[i].fim();
        await passo();
      }
      await falhou;
      await Promise.all([...pesadas.slice(1), ...loja]);
      expect(ordem.slice(5)).toEqual([3]);
    });
  });

  it('serviço do ERP: desiste depois de várias recusas por concorrência', async () => {
    const recusa = () =>
      json(200, { status: '0', statusMessage: 'cancelado por situação de concorrência' });
    const { c } = montarCliente(Array.from({ length: 7 }, () => recusa));
    const r = await c.servico<any>('/gateway/v1/mge/service.sbr?serviceName=X', {});
    expect(r.status).toBe('0');
    expect(c.dormir).toHaveBeenCalledTimes(6);
  });

  it('sem configuração, recusa sem chamar a rede', async () => {
    _reiniciarGatewayParaTeste();
    const { c } = montarCliente([]);
    await expect(c.get('/v1/x')).rejects.toThrow('não configurada');
    expect(c.fetch).not.toHaveBeenCalled();
  });
});

function prismaFalso(inicial: Record<string, string> = {}) {
  const tabela = new Map(Object.entries(inicial));
  return {
    tabela,
    settings: {
      findMany: jest.fn(async ({ where }: any) =>
        [...tabela.entries()]
          .filter(([chave]) => where.chave.in.includes(chave))
          .map(([chave, valor]) => ({ chave, valor })),
      ),
      upsert: jest.fn(async ({ where, create }: any) => {
        tabela.set(where.chave, create.valor);
      }),
      deleteMany: jest.fn(async ({ where }: any) => {
        tabela.delete(where.chave);
      }),
    },
    $transaction: jest.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
  };
}

async function montarPainel(inicial: Record<string, string> = {}) {
  const prisma = prismaFalso(inicial);
  const gateway = {
    testarCredenciais: jest.fn(async () => {}),
    paginar: jest.fn(),
  };
  const svc = new GatewayPainelService(prisma as any, gateway as any);
  await svc.carregar();
  return { prisma, gateway, svc };
}

const GRAVADO = {
  [GATEWAY.ambiente]: 'sandbox',
  [GATEWAY.clientId]: 'id-1',
  [GATEWAY.clientSecret]: 'segredo-1',
  [GATEWAY.xToken]: 'xt-1',
};

describe('GatewayPainelService', () => {
  it('não devolve client_secret nem X-Token', async () => {
    const { svc } = await montarPainel({ ...GRAVADO, [GATEWAY.notaModelo]: '45941' });
    const v = svc.ver();
    expect(v).toEqual({
      configurado: true,
      ambiente: 'sandbox',
      client_id: 'id-1',
      client_secret_configurado: true,
      x_token_configurado: true,
      nota_modelo: 45941,
    });
    expect(JSON.stringify(v)).not.toContain('segredo-1');
    expect(JSON.stringify(v)).not.toContain('xt-1');
  });

  it('testa o login antes de gravar credencial nova', async () => {
    const { svc, gateway, prisma } = await montarPainel();
    await svc.salvar({ clientId: 'id-2', clientSecret: 's2', xToken: 'x2', ambiente: 'sandbox' });
    expect(gateway.testarCredenciais).toHaveBeenCalledWith({
      ambiente: 'sandbox',
      clientId: 'id-2',
      clientSecret: 's2',
      xToken: 'x2',
    });
    expect(prisma.tabela.get(GATEWAY.clientSecret)).toBe('s2');
    expect(configGateway()?.clientId).toBe('id-2');
  });

  it('login recusado não grava nada', async () => {
    const { svc, gateway, prisma } = await montarPainel();
    gateway.testarCredenciais.mockRejectedValueOnce(
      new GatewayError(401, null, null, 'O Gateway recusou as credenciais: invalid_client'),
    );
    await expect(
      svc.salvar({ clientId: 'id-2', clientSecret: 's2', xToken: 'x2', ambiente: 'sandbox' }),
    ).rejects.toThrow(/recusou.*Nada foi gravado/);
    expect(prisma.tabela.size).toBe(0);
  });

  it('segredos vazios mantêm os gravados e não refazem o login', async () => {
    const { svc, gateway, prisma } = await montarPainel(GRAVADO);
    await svc.salvar({ clientId: 'id-1', clientSecret: '', xToken: '', ambiente: 'sandbox' });
    expect(gateway.testarCredenciais).not.toHaveBeenCalled();
    expect(prisma.tabela.get(GATEWAY.clientSecret)).toBe('segredo-1');
  });

  it('produção exige digitar PRODUCAO', async () => {
    const { svc } = await montarPainel();
    await expect(
      svc.salvar({ clientId: 'id', clientSecret: 's', xToken: 'x', ambiente: 'producao' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      svc.salvar({
        clientId: 'id',
        clientSecret: 's',
        xToken: 'x',
        ambiente: 'producao',
        confirmar: 'PRODUCAO',
      }),
    ).resolves.toMatchObject({ ambiente: 'producao' });
  });

  it('nota modelo grava sozinha, sem login, e null apaga', async () => {
    const { svc, gateway, prisma } = await montarPainel();
    await svc.salvar({ notaModelo: 45941 });
    expect(gateway.testarCredenciais).not.toHaveBeenCalled();
    expect(notaModeloGateway()).toBe(45941);
    await svc.salvar({ notaModelo: null });
    expect(prisma.tabela.has(GATEWAY.notaModelo)).toBe(false);
    expect(notaModeloGateway()).toBeNull();
    await expect(svc.salvar({ notaModelo: -3 })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('Client ID vazio apaga as credenciais', async () => {
    const { svc, prisma } = await montarPainel(GRAVADO);
    await svc.salvar({ clientId: '' });
    expect(prisma.tabela.size).toBe(0);
    expect(configGateway()).toBeNull();
  });

  it('testar acha a empresa padrão na lista do Gateway', async () => {
    const { svc, gateway } = await montarPainel(GRAVADO);
    gateway.paginar.mockImplementation(async function* () {
      yield [{ codigoEmpresa: 1, nomeFantasia: 'EMPRESA UM' }];
    });
    await expect(svc.testar()).resolves.toEqual({
      ok: true,
      empresa: { codemp: 1, nome: 'EMPRESA UM' },
      erro: null,
    });
  });
});

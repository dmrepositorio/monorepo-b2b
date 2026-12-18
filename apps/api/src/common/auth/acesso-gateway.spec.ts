import { ForbiddenException } from '@nestjs/common';
import { DashboardService } from '../../modules/dashboard/dashboard.service';
import { AcessoService } from './acesso.service';

/**
 * Posse de pedido e de cliente, e checkups pendentes, só pela API Gateway
 * (o AcessoService não tem mais o SQL antigo).
 */
const vendedor = (codvend: number) => ({ perfil: 'vendedor', codvendSessao: codvend }) as any;
const empresa = (codparc: number) => ({ perfil: 'empresa', codparc }) as any;

function fakeGw(opcoes: {
  pedido?: { codvend: number | null; codparc: number | null } | null;
  carteira?: number[];
}) {
  const carteira = new Set(opcoes.carteira ?? []);
  return {
    emUso: () => true,
    pedido: jest.fn(async () => opcoes.pedido ?? null),
    daCarteira: jest.fn(async (codparc: number) => carteira.has(codparc)),
    endereco: jest.fn(async (codparc: number, codvend?: number) =>
      codvend === undefined || carteira.has(codparc)
        ? { codparc, nomeparc: 'C', tipo: 'RUA', logradouro: 'X' }
        : null,
    ),
  };
}

describe('AcessoService com a API Gateway', () => {
  const montar = (gw: ReturnType<typeof fakeGw>) =>
    new AcessoService(gw as any);

  it('cliente: vendedor só usa cliente da carteira; inexistente responde igual', async () => {
    const gw = fakeGw({ carteira: [172] });
    const acesso = montar(gw);
    await expect(acesso.cliente(vendedor(9), 172)).resolves.toBe(172);
    expect(gw.daCarteira).toHaveBeenCalledWith(172, 9);
    await expect(acesso.cliente(vendedor(9), 500)).rejects.toThrow(
      'Este cliente não está na sua carteira.',
    );
    await expect(acesso.clienteOpcional(vendedor(9), 500)).rejects.toThrow(ForbiddenException);
  });

  it('vendedor sem código na sessão não usa cliente nenhum, sem ir ao ERP', async () => {
    const gw = fakeGw({ carteira: [172] });
    const semCodigo = { perfil: 'vendedor' } as any;
    await expect(montar(gw).exigirCliente(semCodigo, 172)).rejects.toThrow(ForbiddenException);
    await expect(montar(gw).exigirClienteComEndereco(semCodigo, 172)).rejects.toThrow(
      ForbiddenException,
    );
    expect(gw.daCarteira).not.toHaveBeenCalled();
    expect(gw.endereco).not.toHaveBeenCalled();
  });

  it('back office não confere carteira; empresa só a própria conta', async () => {
    const gw = fakeGw({});
    const acesso = montar(gw);
    await expect(acesso.exigirCliente({ perfil: 'admin' } as any, 1)).resolves.toBeUndefined();
    await expect(acesso.exigirCliente(empresa(172), 172)).resolves.toBeUndefined();
    await expect(acesso.exigirCliente(empresa(172), 173)).rejects.toThrow(ForbiddenException);
    await expect(acesso.cliente(empresa(172), 999)).resolves.toBe(172);
    expect(gw.daCarteira).not.toHaveBeenCalled();
  });

  it('vendedor lê o pedido que vendeu sem conferir a carteira', async () => {
    const gw = fakeGw({ pedido: { codvend: 9, codparc: 172 } });
    await expect(montar(gw).exigirPedido(vendedor(9), 5)).resolves.toBeUndefined();
    expect(gw.daCarteira).not.toHaveBeenCalled();
  });

  it('vendedor lê pedido de outro vendedor se o cliente é da carteira dele', async () => {
    const gw = fakeGw({ pedido: { codvend: 1, codparc: 172 }, carteira: [172] });
    await expect(montar(gw).exigirPedido(vendedor(9), 5)).resolves.toBeUndefined();
  });

  it('escrita exige o cliente na carteira, mesmo que o vendedor tenha vendido', async () => {
    const gw = fakeGw({ pedido: { codvend: 9, codparc: 172 } });
    await expect(montar(gw).exigirPedidoEscrita(vendedor(9), 5)).rejects.toThrow(
      ForbiddenException,
    );
    expect(gw.daCarteira).toHaveBeenCalledWith(172, 9);
  });

  it('pedido inexistente ou alheio responde igual', async () => {
    const semPedido = fakeGw({ pedido: null });
    await expect(montar(semPedido).exigirPedido(vendedor(9), 5)).rejects.toThrow('Acesso negado.');
    const alheio = fakeGw({ pedido: { codvend: 1, codparc: 172 } });
    await expect(montar(alheio).exigirPedido(vendedor(9), 5)).rejects.toThrow('Acesso negado.');
  });

  it('empresa só abre o próprio pedido, sem ler carteira', async () => {
    const gw = fakeGw({ pedido: { codvend: 1, codparc: 172 } });
    await expect(montar(gw).exigirPedido(empresa(172), 5)).resolves.toBeUndefined();
    await expect(montar(gw).exigirPedido(empresa(999), 5)).rejects.toThrow(ForbiddenException);
    expect(gw.daCarteira).not.toHaveBeenCalled();
  });

  it('check-in: posse e endereço na mesma leitura', async () => {
    const gw = fakeGw({ carteira: [172] });
    const acesso = montar(gw);
    await expect(acesso.exigirClienteComEndereco(vendedor(9), 172)).resolves.toMatchObject({
      codparc: 172,
      tipo: 'RUA',
    });
    expect(gw.endereco).toHaveBeenCalledWith(172, 9);
    await expect(acesso.exigirClienteComEndereco(vendedor(9), 500)).rejects.toThrow(
      'Este cliente não está na sua carteira.',
    );
  });
});

describe('Checkups pendentes com a API Gateway', () => {
  function montar(carteira: number[], visitados: number[]) {
    const paginas: number[][] = [];
    for (let i = 0; i < carteira.length; i += 50) paginas.push(carteira.slice(i, i + 50));
    let lidas = 0;
    const gw = {
      emUso: () => true,
      async *carteiraAtiva() {
        for (const p of paginas) {
          lidas++;
          yield p.map((codparc) => ({ codparc, nomeparc: `CLIENTE ${codparc}` }));
        }
      },
    };
    const antigo = new Date(Date.now() - 90 * 86_400_000);
    const checkins = {
      ultimoPorCliente: jest.fn(async () => new Map(visitados.map((c) => [c, antigo]))),
    };
    const repo = { findCarteiraAtiva: jest.fn() };
    const svc = new DashboardService(repo as any, {} as any, checkins as any, gw as any);
    return { svc, repo, lidas: () => lidas };
  }

  it('para de ler quando já tem 10 nunca visitados', async () => {
    const carteira = Array.from({ length: 500 }, (_, i) => i + 1);
    const { svc, repo, lidas } = montar(carteira, []);
    const r = await (svc as any).checkupsPendentes(9);
    expect(r).toHaveLength(10);
    expect(r[0].codparc).toBe(1);
    expect(lidas()).toBe(1);
    expect(repo.findCarteiraAtiva).not.toHaveBeenCalled();
  });

  it('lê a carteira inteira quando faltam nunca visitados, e completa com os mais antigos', async () => {
    const carteira = Array.from({ length: 120 }, (_, i) => i + 1);
    const visitados = carteira.filter((c) => c > 3);
    const { svc, lidas } = montar(carteira, visitados);
    const r = await (svc as any).checkupsPendentes(9);
    expect(lidas()).toBe(3);
    expect(r.map((x: any) => x.codparc).slice(0, 3)).toEqual([1, 2, 3]);
    expect(r).toHaveLength(10);
  });
});

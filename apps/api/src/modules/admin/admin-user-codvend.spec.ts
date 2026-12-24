jest.mock('../erp-gateway/vendedores-gateway.service', () => ({ origemGateway: () => 'producao:x' }));
import { AdminUserService } from './admin-user.service';

function montar(o: { codvend?: number | null; erp?: object | null; outra?: object | null; role?: string } = {}) {
  const conta = {
    id: 7n,
    name: 'Ana',
    email: 'ana@exemplo.com',
    role: o.role ?? 'vendedor',
    released: true,
    password: null,
    created_at: null,
    permissions: [],
    user_integrations: o.codvend ? [{ type: 'vendor', seller_code: o.codvend }] : [],
  };
  const op = (nome: string) => jest.fn((args: unknown) => ({ nome, args }));
  const prisma = {
    users: { findUnique: jest.fn(async () => conta), update: jest.fn(async () => conta) },
    user_integrations: {
      findFirst: jest.fn(async () => o.outra ?? null),
      upsert: op('upsert'),
      deleteMany: op('deleteMany'),
    },
    user_sessions: { updateMany: op('sessoes') },
    erp_vendedores: {
      findFirst: jest.fn(async () =>
        o.erp === undefined ? { codvend: 12, ativo: true, removido_no_erp: false, codusu: 3, codemp: 2 } : o.erp,
      ),
    },
    $transaction: jest.fn(async (ops: unknown[]) => ops),
  };
  return { svc: new AdminUserService(prisma as any, {} as any), prisma };
}

describe('AdminUserService: CODVEND da conta', () => {
  it('troca o vendedor e encerra as sessões abertas da pessoa', async () => {
    const { svc, prisma } = montar({ codvend: 9 });
    await svc.atualizar(7, { seller_code: 12 });
    expect(prisma.user_integrations.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { user_id_type: { user_id: 7, type: 'vendor' } },
        update: expect.objectContaining({ seller_code: 12, erp_sync_id: '3', erp_username: null }),
      }),
    );
    expect(prisma.user_sessions.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.user_sessions.updateMany).toHaveBeenCalledWith({
      where: { user_id: 7, ended_at: null },
      data: { ended_at: expect.any(Date) },
    });
  });

  it('na própria conta, a sessão atual continua com o vendedor novo', async () => {
    const { svc, prisma } = montar({ codvend: 9, role: 'admin' });
    await svc.atualizar(7, { seller_code: 12 }, 'sid-1');
    expect(prisma.user_sessions.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { user_id: 7, ended_at: null, id: { not: 'sid-1' } } }),
    );
    expect(prisma.user_sessions.updateMany).toHaveBeenCalledWith({
      where: { id: 'sid-1', user_id: 7 },
      data: { codvend: 12 },
    });
  });

  it('null tira o vínculo; sem mudança ou sem o campo, não mexe em sessão', async () => {
    const a = montar({ codvend: 9 });
    await a.svc.atualizar(7, { seller_code: null });
    expect(a.prisma.user_integrations.deleteMany).toHaveBeenCalledWith({ where: { user_id: 7, type: 'vendor' } });
    const b = montar({ codvend: 9 });
    await b.svc.atualizar(7, { seller_code: 9 });
    await b.svc.atualizar(7, { name: 'Ana B' });
    expect(b.prisma.user_sessions.updateMany).not.toHaveBeenCalled();
    expect(b.prisma.users.update).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['inativo', { erp: { ativo: false, removido_no_erp: false } }, 'vendedor'],
    ['que não existe no ERP', { erp: null }, 'vendedor'],
    ['de outra conta', { outra: { users: { name: 'Bia' } } }, 'vendedor'],
    ['em conta de cliente', {}, 'empresa'],
  ])('recusa vendedor %s sem gravar nada', async (_n, o, role) => {
    const { svc, prisma } = montar({ codvend: 9, role, ...o });
    await expect(svc.atualizar(7, { seller_code: 12, name: 'Outro' })).rejects.toMatchObject({ status: 400 });
    expect(prisma.users.update).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

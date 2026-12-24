import * as bcrypt from 'bcrypt';
import { AdminUserService } from './admin-user.service';

describe('login do painel', () => {
  const conta = (role: string, permissoes: string[] = []) => ({
    id: BigInt(1),
    name: 'Teste',
    email: 't@x.com',
    password: bcrypt.hashSync('senha-certa', 4),
    role,
    released: true,
    permissions: permissoes.map((permission) => ({ permission })),
    user_integrations: [],
  });
  const entrar = (c: unknown, senha = 'senha-certa') =>
    new AdminUserService(
      { users: { findUnique: async () => c } } as any,
      { assinar: async () => 'token' } as any,
    ).login('t@x.com', senha);

  it('admin e supervisor entram', async () => {
    expect((await entrar(conta('admin'))).usuario.perfil).toBe('admin');
    expect((await entrar(conta('supervisor'))).usuario.perfil).toBe('supervisor');
  });

  it('vendedor e cliente sem permissão do painel não entram', async () => {
    await expect(entrar(conta('vendedor', ['pedidos.ver']))).rejects.toThrow('não tem acesso ao painel');
    await expect(entrar(conta('empresa'))).rejects.toThrow('não tem acesso ao painel');
  });

  it('vendedor com permissão do painel marcada entra', async () => {
    expect((await entrar(conta('vendedor', ['admin.checkins.ver']))).token).toBe('token');
  });

  it('senha errada não diz que a conta existe', async () => {
    await expect(entrar(conta('vendedor'), 'errada')).rejects.toThrow('E-mail ou senha inválidos');
  });
});

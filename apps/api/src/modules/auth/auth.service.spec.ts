import 'reflect-metadata';
import { ArgumentsHost, HttpStatus, Logger } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';
import { LoginLockoutService } from './login-lockout.service';
import { UserPayloadBuilder } from './user-payload.builder';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function corpoDoErro(erro: unknown) {
  const status = jest.fn();
  const json = jest.fn();
  status.mockReturnValue({ json });
  const req = {
    method: 'POST',
    path: '/api/gateway/login',
    originalUrl: '/api/gateway/login?type=seller',
    route: { path: '/api/gateway/login' },
  };
  const host = {
    switchToHttp: () => ({ getResponse: () => ({ status }), getRequest: () => req }),
  } as unknown as ArgumentsHost;
  new HttpExceptionFilter().catch(erro, host);
  return { status: status.mock.calls[0][0], body: json.mock.calls[0][0] };
}

async function falha(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('deveria ter falhado');
}

const EMPRESA = {
  codusu: 55,
  nomeusu: 'SANKHYA',
  nomeusucplt: 'Vendedor Nove',
  email: 'erp@empresa.com',
  codemp: 1,
  cgc: '11111111000111',
  nomefantasia: 'EMPRESA',
  razaosocial: 'EMPRESA LTDA',
  codcencus: 10,
  codcencuspai: 0,
  descrcencus: 'VENDAS',
};

describe('AuthService — login do vendedor com conta do B2B', () => {
  let hash: string;
  let prisma: any;
  let contas: any;
  let clientes: any;
  let tokens: any;
  let lockout: LoginLockoutService;
  let service: AuthService;

  const vinculo = (over: Record<string, any> = {}, users: Record<string, any> = {}) => ({
    user_id: 2n,
    seller_code: 9,
    erp_username: null,
    erp_sync_id: '55',
    meta: { codemp: 1, codtabcalc: 0 },
    ...over,
    users: {
      id: 2n,
      name: 'Vendedor Nove',
      email: 'nove@empresa.com',
      password: hash,
      released: true,
      ...users,
    },
  });

  beforeAll(async () => {
    hash = await bcrypt.hash('senha-certa-1', 4);
  });

  beforeEach(() => {
    prisma = {
      user_integrations: { findFirst: jest.fn() },
      users: {
        findUnique: jest.fn(async () => ({ role: 'vendedor', permissions: [] })),
        findFirst: jest.fn(),
        update: jest.fn(async () => ({})),
      },
    };
    contas = {
      dadosDoVendedor: jest.fn(async () => EMPRESA),
      dadosDoUsuario: jest.fn(async () => EMPRESA),
      vendedorPadrao: jest.fn(async () => 75),
      clienteAtivoPorDocumento: jest.fn(async () => null),
    };
    clientes = { porCodigo: jest.fn(async () => null) };
    tokens = { assinar: jest.fn(async () => 'tok'), gravarDados: jest.fn() };
    lockout = new LoginLockoutService();
    service = new AuthService(
      prisma,
      contas,
      clientes,
      new UserPayloadBuilder(),
      tokens,
      lockout,
    );
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  it('entra com e-mail e senha do B2B, lendo a empresa pelo vendedor', async () => {
    prisma.user_integrations.findFirst.mockResolvedValue(vinculo());

    const r: any = await service.loginVendor('Nove@Empresa.com', 'senha-certa-1', '198.51.100.1');

    expect(r.autorizado).toBe(true);
    expect(r.usuario.codvend).toBe(9);
    expect(r.usuario.email).toBe('nove@empresa.com');
    expect(r.usuario.empresa.cgc).toBe('11111111000111');
    expect(contas.dadosDoVendedor).toHaveBeenCalledWith(9);
    expect(contas.dadosDoUsuario).not.toHaveBeenCalled();
    const where = prisma.user_integrations.findFirst.mock.calls[0][0].where;
    expect(where.type).toBe('vendor');
    expect(where.OR[0].users.email.equals).toBe('nove@empresa.com');
  });

  it('vínculo antigo (usuário do ERP) continua lendo pelo usuário', async () => {
    prisma.user_integrations.findFirst.mockResolvedValue(vinculo({ erp_username: 'sankhya' }));

    await service.loginVendor('SANKHYA', 'senha-certa-1', '198.51.100.2');

    expect(contas.dadosDoUsuario).toHaveBeenCalledWith('SANKHYA', 1);
  });

  it.each([
    ['senha errada', () => vinculo(), 'errada'],
    ['conta sem senha (convite não usado)', () => vinculo({}, { password: null }), 'qualquer'],
    ['conta inexistente', () => null, 'senha-certa-1'],
  ])('%s → 400 genérico e conta falha no bloqueio', async (_n, achar, senha) => {
    prisma.user_integrations.findFirst.mockResolvedValue(achar());
    const ip = '198.51.100.3';

    const erro = await falha(service.loginVendor('x@empresa.com', senha, ip));
    const { status, body } = corpoDoErro(erro);

    expect(status).toBe(HttpStatus.BAD_REQUEST);
    expect(body).toEqual({
      status: 'bad_request',
      trace_id: expect.stringMatching(UUID_V4),
      show: true,
      error: 'Usuário ou senha inválidos',
    });
    expect(tokens.assinar).not.toHaveBeenCalled();
  });

  it('senha errada repetida bloqueia o par e-mail + IP', async () => {
    prisma.user_integrations.findFirst.mockResolvedValue(vinculo());
    const ip = '198.51.100.4';
    for (let i = 0; i < 5; i++) {
      await falha(service.loginVendor('nove@empresa.com', `errada-${i}`, ip));
    }
    const erro: any = await falha(service.loginVendor('nove@empresa.com', 'senha-certa-1', ip));
    expect(erro.getStatus()).toBe(429);
  });

  it('vendedor desativado não entra, mesmo com a senha certa', async () => {
    prisma.user_integrations.findFirst.mockResolvedValue(vinculo({}, { released: false }));

    const erro: any = await falha(service.loginVendor('nove@empresa.com', 'senha-certa-1', '198.51.100.5'));

    expect(erro.message).toContain('Acesso desativado');
    expect(tokens.assinar).not.toHaveBeenCalled();
  });

  it('sem empresa no ERP recusa com 400 em vez de derrubar o app', async () => {
    prisma.user_integrations.findFirst.mockResolvedValue(vinculo());
    contas.dadosDoVendedor.mockResolvedValue(null);

    const erro: any = await falha(service.loginVendor('nove@empresa.com', 'senha-certa-1', '198.51.100.6'));

    expect(erro.getStatus()).toBe(400);
    expect(erro.message).toContain('Empresa do vendedor');
  });

  describe('perfil', () => {
    const sessao: any = { id: 2, sid: 's1' };

    it('troca a senha conferindo a atual com bcrypt', async () => {
      prisma.users.findFirst.mockResolvedValue({ id: 2n, password: hash });

      await expect(service.alterarSenhaVendedor(sessao, 'senha-certa-1', 'nova-senha-2')).resolves.toEqual({
        alterada: true,
      });
      const data = prisma.users.update.mock.calls[0][0].data;
      expect(await bcrypt.compare('nova-senha-2', data.password)).toBe(true);
    });

    it('recusa a troca com a senha atual errada', async () => {
      prisma.users.findFirst.mockResolvedValue({ id: 2n, password: hash });

      await expect(service.alterarSenhaVendedor(sessao, 'errada', 'nova-senha-2')).rejects.toThrow(
        'Senha atual incorreta',
      );
      expect(prisma.users.update).not.toHaveBeenCalled();
    });

    it('troca o e-mail só no B2B e recusa e-mail de outra conta', async () => {
      prisma.users.findFirst.mockResolvedValue({ id: 2n });
      prisma.users.findUnique.mockResolvedValueOnce(null);
      await expect(service.alterarEmailVendedor(sessao, ' Novo@Empresa.com ')).resolves.toEqual({
        email: 'novo@empresa.com',
      });
      expect(tokens.gravarDados).toHaveBeenCalledWith('s1', 'email', 'novo@empresa.com');

      prisma.users.findUnique.mockResolvedValueOnce({ id: 99n });
      await expect(service.alterarEmailVendedor(sessao, 'outro@empresa.com')).rejects.toThrow(
        'já é usado',
      );
    });

    it('conta que não é de vendedor não troca nada por aqui', async () => {
      prisma.users.findFirst.mockResolvedValue(null);
      await expect(service.alterarSenhaVendedor(sessao, 'a', 'b')).rejects.toThrow('Só o vendedor');
    });
  });

  describe('login da empresa (dados do ERP pela API Gateway)', () => {
    const empresa = (over: Record<string, any> = {}) => ({
      user_id: 7n,
      seller_code: null,
      erp_sync_id: '121',
      users: {
        id: 7n,
        name: 'Real Auto Pecas',
        email: 'conta@real.com',
        documento: '10266118000110',
        password: hash,
        email_verified_at: new Date(),
        released: true,
      },
      ...over,
    });
    const parceiro = {
      codparc: 121,
      nomeparc: 'REAL AUTO PECAS',
      razaosocial: 'REAL AUTO PECAS LTDA',
      cgc_cpf: '10266118000110',
      email: 'erp@real.com',
      codvend: 0,
    };

    it('cliente sem vendedor no cadastro cai no vendedor de atendimento padrão', async () => {
      prisma.user_integrations.findFirst
        .mockResolvedValueOnce(empresa())
        .mockResolvedValueOnce(null);
      clientes.porCodigo.mockResolvedValue(parceiro);

      const r: any = await service.loginCompany('10.266.118/0001-10', 'senha-certa-1', '198.51.100.7');

      expect(r.autorizado).toBe(true);
      expect(clientes.porCodigo).toHaveBeenCalledWith(121);
      expect(contas.vendedorPadrao).toHaveBeenCalled();
      expect(contas.dadosDoVendedor).toHaveBeenCalledWith(75);
      expect(r.usuario.codvend).toBe(75);
      expect(r.usuario.email).toBe('erp@real.com');
      expect(r.usuario.customer.codparc).toBe(121);
    });

    it('vendedor do cadastro do cliente vale mais que o padrão', async () => {
      prisma.user_integrations.findFirst
        .mockResolvedValueOnce(empresa())
        .mockResolvedValueOnce(null);
      clientes.porCodigo.mockResolvedValue({ ...parceiro, codvend: 9 });

      const r: any = await service.loginCompany('10266118000110', 'senha-certa-1', '198.51.100.8');

      expect(r.usuario.codvend).toBe(9);
      expect(contas.vendedorPadrao).not.toHaveBeenCalled();
    });

    it('sem conta: diz se o CNPJ é cliente no ERP ou não', async () => {
      prisma.user_integrations.findFirst.mockResolvedValue(null);
      contas.clienteAtivoPorDocumento.mockResolvedValueOnce(parceiro);
      const comCadastro: any = await falha(
        service.loginCompany('10266118000110', 'x', '198.51.100.9'),
      );
      expect(comCadastro.message).toBe('Usuário não cadastrado');
      expect(contas.clienteAtivoPorDocumento).toHaveBeenCalledWith('10266118000110');

      const semCadastro: any = await falha(
        service.loginCompany('11222333000181', 'x', '198.51.100.10'),
      );
      expect(semCadastro.message).toBe('Cliente não cadastrado');
    });
  });
});

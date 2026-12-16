import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { createHash } from 'crypto';
import { LINK_INVALIDO, VendedorAcessoService, urlLoja } from './vendedor-acesso.service';

jest.mock('../erp-gateway/vendedores-gateway.service', () => ({
  origemGateway: () => 'sandbox:cli',
}));

const sha = (t: string) => createHash('sha256').update(t).digest('hex');

describe('VendedorAcessoService', () => {
  let prisma: any;
  let mail: any;
  let service: VendedorAcessoService;
  const env = { ...process.env };

  const erp = {
    codvend: 9,
    origem: 'sandbox:cli',
    nome: 'ALMIRSON',
    ativo: true,
    removido_no_erp: false,
    codemp: 1,
    codusu: 55,
  };

  beforeEach(() => {
    process.env.LOJA_PUBLIC_URL = 'https://loja.exemplo.com/';
    prisma = {
      erp_vendedores: { findFirst: jest.fn(async () => erp) },
      user_integrations: { findFirst: jest.fn(async () => null), findMany: jest.fn() },
      users: {
        findUnique: jest.fn(async () => null),
        findFirst: jest.fn(),
        findUniqueOrThrow: jest.fn(async () => ({
          id: 7n,
          name: 'ALMIRSON',
          email: 'almirson@empresa.com',
          password: null,
          released: true,
          acesso_links: [{ expira_em: new Date('2026-12-23T00:00:00Z') }],
        })),
        create: jest.fn(async () => ({ id: 7n })),
        update: jest.fn(async () => ({ id: 7n })),
      },
      acesso_links: {
        updateMany: jest.fn(async () => ({ count: 1 })),
        create: jest.fn(async () => ({ id: 100n })),
        delete: jest.fn(async () => ({})),
        findUnique: jest.fn(),
      },
      user_sessions: { updateMany: jest.fn(async () => ({ count: 0 })) },
      $transaction: jest.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
    };
    mail = {
      enviarLinkAcesso: jest.fn(async () => undefined),
      reservarIntervaloCodigo: jest.fn(async () => ({ permitido: true, token: 1, escopo: 'codigo' })),
      liberarReservaCodigo: jest.fn(),
    };
    service = new VendedorAcessoService(prisma, mail);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.env = { ...env };
    jest.restoreAllMocks();
  });

  describe('convite', () => {
    it('cria a conta do vendedor, guarda só o hash do link e manda o e-mail', async () => {
      const r = await service.convidar(9, ' Almirson@Empresa.com ', 1);

      const criada = prisma.users.create.mock.calls[0][0].data;
      expect(criada.email).toBe('almirson@empresa.com');
      expect(criada.role).toBe('vendedor');
      expect(criada.password).toBeUndefined();
      expect(criada.user_integrations.create).toMatchObject({
        type: 'vendor',
        seller_code: 9,
        erp_sync_id: '55',
        meta: { codemp: 1 },
      });

      const link = prisma.acesso_links.create.mock.calls[0][0].data;
      expect(link.finalidade).toBe('convite');
      const enviado = mail.enviarLinkAcesso.mock.calls[0][1];
      const token = new URL(enviado.link).searchParams.get('token') as string;
      expect(enviado.link.startsWith('https://loja.exemplo.com/entrar/acesso?token=')).toBe(true);
      expect(link.token_hash).toBe(sha(token));
      expect(link.token_hash).not.toContain(token);
      expect(link.expira_em.getTime() - Date.now()).toBeGreaterThan(6.9 * 24 * 3600_000);
      expect(r).toEqual({
        codvend: 9,
        situacao: 'convidado',
        email: 'almirson@empresa.com',
        convite_expira_em: '2026-12-23T00:00:00.000Z',
      });
    });

    it('reconvite reaproveita a conta e invalida o link anterior', async () => {
      prisma.user_integrations.findFirst.mockResolvedValue({
        user_id: 7n,
        users: { released: true },
      });

      await service.convidar(9, 'almirson@empresa.com', 1);

      expect(prisma.users.create).not.toHaveBeenCalled();
      expect(prisma.users.update.mock.calls[0][0]).toMatchObject({
        where: { id: 7n },
        data: { email: 'almirson@empresa.com' },
      });
      expect(prisma.acesso_links.updateMany.mock.calls[0][0].where).toEqual({
        user_id: 7n,
        finalidade: 'convite',
        usado_em: null,
      });
    });

    it('e-mail de outra conta → 400, sem criar nada', async () => {
      prisma.users.findUnique.mockResolvedValue({ id: 50n });

      await expect(service.convidar(9, 'admin@empresa.com', 1)).rejects.toThrow('outra conta');
      expect(prisma.users.create).not.toHaveBeenCalled();
      expect(mail.enviarLinkAcesso).not.toHaveBeenCalled();
    });

    it.each([
      ['inativo', { ativo: false }],
      ['removido do ERP', { removido_no_erp: true }],
    ])('vendedor %s não recebe convite', async (_n, over) => {
      prisma.erp_vendedores.findFirst.mockResolvedValue({ ...erp, ...over });
      await expect(service.convidar(9, 'a@b.com', 1)).rejects.toThrow('inativo ou removido');
    });

    it('vendedor fora do espelho → 404', async () => {
      prisma.erp_vendedores.findFirst.mockResolvedValue(null);
      await expect(service.convidar(9, 'a@b.com', 1)).rejects.toThrow('não encontrado');
    });

    it('acesso desativado precisa ser reativado antes', async () => {
      prisma.user_integrations.findFirst.mockResolvedValue({ user_id: 7n, users: { released: false } });
      await expect(service.convidar(9, 'a@b.com', 1)).rejects.toThrow('reative');
    });

    it('e-mail que não sai apaga o link e responde 502', async () => {
      mail.enviarLinkAcesso.mockRejectedValue(new Error('smtp fora'));

      const erro: any = await service.convidar(9, 'a@b.com', 1).catch((e) => e);

      expect(erro.getStatus()).toBe(502);
      expect(prisma.acesso_links.delete).toHaveBeenCalledWith({ where: { id: 100n } });
    });
  });

  describe('link', () => {
    const TOKEN = 'a'.repeat(43);
    const link = (over: Record<string, any> = {}, users: Record<string, any> = {}) => ({
      id: 100n,
      user_id: 7n,
      finalidade: 'convite',
      usado_em: null,
      expira_em: new Date(Date.now() + 60_000),
      ...over,
      users: { name: 'ALMIRSON', email: 'almirson@empresa.com', released: true, email_verified_at: null, ...users },
    });

    it('cria a senha com bcrypt, gasta o link e derruba as sessões', async () => {
      prisma.acesso_links.findUnique.mockResolvedValue(link());

      await expect(service.definirSenha(TOKEN, 'senha-nova-1')).resolves.toEqual({
        email: 'almirson@empresa.com',
      });

      expect(prisma.acesso_links.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { token_hash: sha(TOKEN) } }),
      );
      const data = prisma.users.update.mock.calls[0][0].data;
      expect(await bcrypt.compare('senha-nova-1', data.password)).toBe(true);
      expect(data.email_verified_at).toBeInstanceOf(Date);
      expect(prisma.acesso_links.updateMany.mock.calls[0][0].where).toEqual({ id: 100n, usado_em: null });
      expect(prisma.user_sessions.updateMany).toHaveBeenCalled();
    });

    it.each([
      ['vencido', link({ expira_em: new Date(Date.now() - 1) })],
      ['já usado', link({ usado_em: new Date() })],
      ['de conta desativada', link({}, { released: false })],
      ['inexistente', null],
    ])('link %s → 400', async (_n, achado) => {
      prisma.acesso_links.findUnique.mockResolvedValue(achado);
      await expect(service.definirSenha(TOKEN, 'senha-nova-1')).rejects.toThrow(LINK_INVALIDO);
      expect(prisma.users.update).not.toHaveBeenCalled();
    });

    it('token com formato estranho nem chega ao banco', async () => {
      await expect(service.verLink("x' or 1=1")).rejects.toThrow(LINK_INVALIDO);
      expect(prisma.acesso_links.findUnique).not.toHaveBeenCalled();
    });

    it('dois envios ao mesmo tempo: o segundo não vale', async () => {
      prisma.acesso_links.findUnique.mockResolvedValue(link());
      prisma.acesso_links.updateMany.mockResolvedValueOnce({ count: 0 });
      await expect(service.definirSenha(TOKEN, 'senha-nova-1')).rejects.toThrow(LINK_INVALIDO);
    });
  });

  describe('esqueci a senha', () => {
    it('conta ativa recebe link de 1 hora', async () => {
      prisma.users.findFirst.mockResolvedValue({ id: 7n, name: 'ALMIRSON' });

      await expect(service.esqueciSenha('Almirson@Empresa.com')).resolves.toEqual({ enviado: true });

      expect(prisma.acesso_links.create.mock.calls[0][0].data.finalidade).toBe('senha');
      expect(mail.enviarLinkAcesso.mock.calls[0][1]).toMatchObject({ finalidade: 'senha', validade: '1 hora' });
    });

    it('e-mail sem conta responde igual e não manda nada', async () => {
      prisma.users.findFirst.mockResolvedValue(null);
      await expect(service.esqueciSenha('ninguem@x.com')).resolves.toEqual({ enviado: true });
      expect(mail.enviarLinkAcesso).not.toHaveBeenCalled();
    });

    it('falha no envio responde igual e libera o intervalo', async () => {
      prisma.users.findFirst.mockResolvedValue({ id: 7n, name: 'ALMIRSON' });
      mail.enviarLinkAcesso.mockRejectedValue(new Error('smtp'));
      await expect(service.esqueciSenha('almirson@empresa.com')).resolves.toEqual({ enviado: true });
      expect(mail.liberarReservaCodigo).toHaveBeenCalled();
    });
  });

  it('desativar derruba as sessões e os links abertos', async () => {
    prisma.user_integrations.findFirst.mockResolvedValue({ user_id: 7n });

    await service.desativar(9);

    expect(prisma.users.update.mock.calls[0][0].data.released).toBe(false);
    expect(prisma.user_sessions.updateMany.mock.calls[0][0].where).toEqual({ user_id: 7n, ended_at: null });
    expect(prisma.acesso_links.updateMany.mock.calls[0][0].where).toEqual({ user_id: 7n, usado_em: null });
  });

  it('acessos: situação e e-mail inventado escondido', async () => {
    prisma.user_integrations.findMany.mockResolvedValue([
      { seller_code: 1, users: { email: 'a@x.com', password: 'h', released: true, acesso_links: [] } },
      { seller_code: 2, users: { email: 'sankhya@vendedor.erp', password: null, released: true, acesso_links: [] } },
      { seller_code: 3, users: { email: 'c@x.com', password: 'h', released: false, acesso_links: [] } },
    ]);
    const r = await service.acessos();
    expect(r.map((a) => [a.codvend, a.situacao, a.email])).toEqual([
      [1, 'ativo', 'a@x.com'],
      [2, 'sem_acesso', null],
      [3, 'desativado', 'c@x.com'],
    ]);
  });

  it('endereço da loja vem do API_PUBLIC_URL quando não há LOJA_PUBLIC_URL', () => {
    delete process.env.LOJA_PUBLIC_URL;
    process.env.API_PUBLIC_URL = 'https://api-b2b.exemplo.com/api';
    expect(urlLoja()).toBe('https://b2b.exemplo.com');
  });
});

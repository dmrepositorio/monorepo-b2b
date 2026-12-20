import { Logger } from '@nestjs/common';
import { CheckoutService } from './checkout.service';

describe('CheckoutService — dados do cliente e do vendedor pela API Gateway', () => {
  const criar = jest.fn(async ({ data }: any) => ({
    id: 1n,
    ...data,
    observacao: data.observacao,
  }));
  const prisma = { checkouts: { create: criar } };
  const clientesErp = {
    resumo: jest.fn(async () => ({
      nomeparc: 'REAL AUTO PECAS',
      cnpj: '10266118000110',
      cidade: 'GOIANIA/GO',
    })),
    apelidoVendedor: jest.fn(async () => 'ALMIRSON'),
  };
  const svc = new CheckoutService(prisma as any, clientesErp as any);

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  it('guarda nome, CNPJ, Cidade/UF do cliente e apelido do vendedor lidos do ERP', async () => {
    const r = await svc.registrar({ codparc: 121, codvend: 9, observacao: ' visita ' } as any);

    expect(clientesErp.resumo).toHaveBeenCalledWith(121);
    expect(clientesErp.apelidoVendedor).toHaveBeenCalledWith(9);
    expect(criar.mock.calls[0][0].data).toMatchObject({
      codparc: 121,
      nomeparc: 'REAL AUTO PECAS',
      cliente_cnpj: '10266118000110',
      cliente_cidade: 'GOIANIA/GO',
      codvend: 9,
      nomevend: 'ALMIRSON',
      observacao: 'visita',
    });
    expect(r.nomevend).toBe('ALMIRSON');
  });

  it('ERP sem resposta não impede o check-out: grava sem os nomes, com o da sessão', async () => {
    clientesErp.resumo.mockRejectedValueOnce(new Error('Gateway não respondeu'));
    clientesErp.apelidoVendedor.mockRejectedValueOnce(new Error('Gateway não respondeu'));

    await svc.registrar({ codparc: 121, codvend: 9 } as any, 'Vendedor da Sessão');

    expect(criar.mock.calls[0][0].data).toMatchObject({
      nomeparc: null,
      cliente_cnpj: null,
      cliente_cidade: null,
      nomevend: 'Vendedor da Sessão',
    });
  });
});

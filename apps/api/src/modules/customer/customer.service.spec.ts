import 'reflect-metadata';
import { ArgumentsHost, HttpStatus, Logger } from '@nestjs/common';
import { CustomerService } from './customer.service';
import { ClientesGravacaoService } from '../erp-gateway/clientes-gravacao.service';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function criarHost() {
  const status = jest.fn();
  const json = jest.fn();
  status.mockReturnValue({ json });

  const req = {
    method: 'POST',
    path: '/api/customers',
    originalUrl: '/api/customers',
    route: { path: '/api/customers' },
  };

  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => req,
    }),
  } as unknown as ArgumentsHost;

  return { host, status, json };
}

describe('CustomerService — mensagens de negócio pelo HttpExceptionFilter (B2B-18)', () => {
  let service: CustomerService;
  let filter: HttpExceptionFilter;
  let gateway: { post: jest.Mock };
  let clientesErp: {
    porDocumento: jest.Mock;
    vendedorAtivo: jest.Mock;
    porCodigo: jest.Mock;
  };

  const dtoBase = {
    name: 'AUTO PECAS TESTE',
    document: '11222333000181',
    person_type: 'J',
    postal_code: '74000000',
    seller_id: 99,
  };

  beforeEach(() => {
    gateway = { post: jest.fn() };
    clientesErp = {
      porDocumento: jest.fn(async () => null),
      vendedorAtivo: jest.fn(async () => true),
      porCodigo: jest.fn(async () => null),
    };
    // CEP resolvido por um cliente do ERP que já mora nele.
    const lr = {
      primeiro: jest.fn(async () => ({
        CEP: '74000000',
        CODEND: '1',
        CODBAI: '2',
        CODCID: '3',
        Endereco_NOMEEND: 'RUA TESTE',
        Bairro_NOMEBAI: 'CENTRO',
        Cidade_NOMECID: 'GOIANIA',
        Cidade_CODMUNFIS: '5208707',
        Cidade_UnidadeFederativa_UF: 'GO',
      })),
    };
    const gravacao = new ClientesGravacaoService(gateway as any, lr as any, {} as any);

    service = new CustomerService({} as any, clientesErp as any, gravacao, {} as any);
    filter = new HttpExceptionFilter();
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('vendedor inativo/inexistente passa pelo filtro com show:true, mensagem real e sem "Erro interno"', async () => {
    clientesErp.vendedorAtivo.mockResolvedValueOnce(false);

    let erro: unknown;
    try {
      await service.create(dtoBase);
    } catch (e) {
      erro = e;
    }

    expect(erro).toBeDefined();

    const { host, status, json } = criarHost();
    filter.catch(erro, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    const body = json.mock.calls[0][0];
    expect(body).toEqual({
      status: 'bad_request',
      trace_id: expect.stringMatching(UUID_V4),
      show: true,
      error:
        'O vendedor 99 está inativo ou não existe no ERP, e o cliente entra na carteira dele. Peça para ativar o vendedor no ERP.',
    });
    expect(body.error).not.toBe('Erro interno');
    expect(JSON.stringify(body)).not.toMatch(/Sankhya|Oracle|ORA-/i);
  });

  it('ausência do código no retorno do POST de cliente passa pelo filtro com show:true e sem "Sankhya"', async () => {
    gateway.post.mockResolvedValueOnce({});

    let erro: unknown;
    try {
      await service.create(dtoBase);
    } catch (e) {
      erro = e;
    }

    expect(erro).toBeDefined();

    const { host, status, json } = criarHost();
    filter.catch(erro, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    const body = json.mock.calls[0][0];
    expect(body).toEqual({
      status: 'bad_request',
      trace_id: expect.stringMatching(UUID_V4),
      show: true,
      error: 'O ERP não devolveu o código do cliente criado',
    });
    expect(body.error).not.toBe('Erro interno');
    expect(JSON.stringify(body)).not.toMatch(/Sankhya|Oracle|ORA-/i);
  });
});

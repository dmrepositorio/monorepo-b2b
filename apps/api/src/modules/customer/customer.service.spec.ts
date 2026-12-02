import 'reflect-metadata';
import { ArgumentsHost, HttpStatus, Logger } from '@nestjs/common';
import { CustomerService } from './customer.service';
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
  let sankhya: { saveRecord: jest.Mock; lookupCep: jest.Mock };
  let repo: {
    findParceiroByDocumento: jest.Mock;
    vendedorAtivo: jest.Mock;
    findAddressByCep: jest.Mock;
    findParceiroByCodparc: jest.Mock;
  };

  const dtoBase = {
    name: 'AUTO PECAS TESTE',
    document: '11222333000181',
    person_type: 'J',
    postal_code: '74000000',
    seller_id: 99,
  };

  beforeEach(() => {
    sankhya = {
      saveRecord: jest.fn(),
      lookupCep: jest.fn(),
    };
    repo = {
      findParceiroByDocumento: jest.fn(async () => null),
      vendedorAtivo: jest.fn(async () => true),
      findAddressByCep: jest.fn(async () => ({
        cep: '74000000',
        codend: 1,
        codbai: 2,
        codcid: 3,
        logradouro: 'RUA TESTE',
        bairro: 'CENTRO',
        cidade: 'GOIANIA',
        uf: 'GO',
      })),
      findParceiroByCodparc: jest.fn(async () => null),
    };

    service = new CustomerService(sankhya as any, repo as any, {} as any);
    filter = new HttpExceptionFilter();
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('vendedor inativo/inexistente passa pelo filtro com show:true, mensagem real e sem "Erro interno"', async () => {
    repo.vendedorAtivo.mockResolvedValueOnce(false);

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

  it('ausência de codparc no retorno do saveRecord passa pelo filtro com show:true e sem "Sankhya"', async () => {
    sankhya.saveRecord.mockResolvedValueOnce({});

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
      error: 'O ERP não retornou o código do parceiro criado',
    });
    expect(body.error).not.toBe('Erro interno');
    expect(JSON.stringify(body)).not.toMatch(/Sankhya|Oracle|ORA-/i);
  });
});

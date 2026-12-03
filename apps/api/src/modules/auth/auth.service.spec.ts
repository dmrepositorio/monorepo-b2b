import 'reflect-metadata';
import { ArgumentsHost, HttpStatus, Logger } from '@nestjs/common';
import { AuthService } from './auth.service';
import { LoginLockoutService } from './login-lockout.service';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function criarHost() {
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
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => req,
    }),
  } as unknown as ArgumentsHost;

  return { host, status, json };
}

describe('AuthService — mensagens de negócio pelo HttpExceptionFilter (B2B-18)', () => {
  let service: AuthService;
  let filter: HttpExceptionFilter;
  let sankhya: { login: jest.Mock; liberarLicenca: jest.Mock };

  beforeEach(() => {
    sankhya = {
      login: jest.fn(),
      liberarLicenca: jest.fn(),
    };

    service = new AuthService(
      {} as any,
      sankhya as any,
      {} as any,
      {} as any,
      {} as any,
      new LoginLockoutService(),
    );
    filter = new HttpExceptionFilter();
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('recusa do ERP por licença/bloqueio passa pelo filtro com show:true, motivo real e sem "Erro interno"', async () => {
    sankhya.login.mockResolvedValueOnce({
      session: null,
      invalidCredentials: true,
      motivo: 'Licença expirada',
    });

    let erro: unknown;
    try {
      await service.loginVendor('VENDEDOR1', 'senha123', '198.51.100.1');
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
      error: 'O ERP recusou o login: Licença expirada',
    });
    expect(body.error).not.toBe('Erro interno');
    expect(JSON.stringify(body)).not.toMatch(/Sankhya|Oracle|ORA-/i);
  });

  it('recusa por senha incorreta continua genérica com show:true', async () => {
    sankhya.login.mockResolvedValueOnce({
      session: null,
      invalidCredentials: true,
      motivo: 'Senha incorreta',
    });

    let erro: unknown;
    try {
      await service.loginVendor('VENDEDOR1', 'errada', '198.51.100.2');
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
      error: 'Usuário ou senha inválidos',
    });
  });
});

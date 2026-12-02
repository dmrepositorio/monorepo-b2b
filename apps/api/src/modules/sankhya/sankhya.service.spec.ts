import 'reflect-metadata';
import {
  ArgumentsHost,
  HttpStatus,
  InternalServerErrorException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { SankhyaService, sqlString } from './sankhya.service';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';

/**
 * Login técnico no Sankhya: 1 nova tentativa em indisponibilidade e 503 em vez
 * de 500 quando a indisponibilidade persiste (B2B-9).
 */

const MENSAGEM_INDISPONIVEL =
  'ERP temporariamente indisponível. Tente novamente em instantes.';
const MENSAGEM_AUTENTICACAO = 'Não foi possível autenticar no Sankhya';

function criarService() {
  process.env.API_SANKHYA_URL = 'http://erp.local/mge/service.sbr';
  process.env.SANKHYA_USERNAME = 'tecnico';
  process.env.SANKHYA_PASSWORD = 'segredo-de-teste';

  const service = new SankhyaService();
  const request = jest.fn();
  (service as any).http = { request };

  return {
    service,
    request,
    session: (force = false) => (service as any).session_(force) as Promise<string>,
  };
}

function erroTimeout() {
  return Object.assign(new Error('timeout of 60000ms exceeded'), {
    code: 'ECONNABORTED',
  });
}

describe('SankhyaService — login() e sessão técnica (B2B-9)', () => {
  let warn: jest.SpyInstance;
  let error: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe('login()', () => {
    it('retorna session quando o Sankhya responde status 1 com jsessionid', async () => {
      const { service, request } = criarService();
      request.mockResolvedValueOnce({
        data: { status: '1', responseBody: { jsessionid: { $: 'sess-123' } } },
      });

      const res = await service.login('vendedor', 'senha');

      expect(res).toEqual({ session: 'sess-123', invalidCredentials: false });
      expect(res.indisponivel).toBeUndefined();
    });

    it('retorna invalidCredentials=true sem indisponivel quando o Sankhya recusa (status 0)', async () => {
      const { service, request } = criarService();
      request.mockResolvedValueOnce({
        data: { status: '0', statusMessage: 'Usuário ou senha inválido' },
      });

      const res = await service.login('vendedor', 'errada');

      expect(res).toEqual({
        session: null,
        invalidCredentials: true,
        motivo: 'Usuário ou senha inválido',
      });
      expect(res.indisponivel).toBeUndefined();
    });

    it('retorna session nula sem indisponivel quando status 1 vem sem jsessionid', async () => {
      const { service, request } = criarService();
      request.mockResolvedValueOnce({
        data: { status: '1', responseBody: {} },
      });

      const res = await service.login('tecnico', 'segredo');

      expect(res).toEqual({ session: null, invalidCredentials: false });
      expect(res.indisponivel).toBeUndefined();
    });

    it('retorna indisponivel=true em timeout do axios (ECONNABORTED)', async () => {
      const { service, request } = criarService();
      request.mockRejectedValueOnce(erroTimeout());

      const res = await service.login('tecnico', 'segredo');

      expect(res).toEqual({
        session: null,
        invalidCredentials: false,
        indisponivel: true,
      });
      expect(error).toHaveBeenCalled();
    });

    it('retorna indisponivel=true em falha HTTP 5xx do ERP', async () => {
      const { service, request } = criarService();
      request.mockRejectedValueOnce(
        Object.assign(new Error('Request failed with status code 503'), {
          code: 'ERR_BAD_RESPONSE',
        }),
      );

      const res = await service.login('tecnico', 'segredo');

      expect(res).toEqual({
        session: null,
        invalidCredentials: false,
        indisponivel: true,
      });
    });
  });

  describe('session_()', () => {
    it('1ª tentativa indisponível aguarda ~1s, repete 1 vez e devolve a sessão quando a 2ª sucede', async () => {
      jest.useFakeTimers();
      const { service, session } = criarService();
      const loginSpy = jest
        .spyOn(service, 'login')
        .mockResolvedValueOnce({ session: null, invalidCredentials: false, indisponivel: true })
        .mockResolvedValueOnce({ session: 'sess-ok', invalidCredentials: false });

      const promessa = session();
      await Promise.resolve();

      expect(loginSpy).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledTimes(1);

      // Ainda não completou 1s: não pode ter disparado a 2ª tentativa.
      await jest.advanceTimersByTimeAsync(999);
      expect(loginSpy).toHaveBeenCalledTimes(1);

      // Ao completar 1s, dispara a 2ª tentativa e resolve com a sessão.
      await jest.advanceTimersByTimeAsync(1);
      expect(await promessa).toBe('sess-ok');
      expect(loginSpy).toHaveBeenCalledTimes(2);
      expect((service as any).pendingLogin).toBeNull();

      // Sessão fica em cache para a chamada seguinte.
      expect(await session()).toBe('sess-ok');
      expect(loginSpy).toHaveBeenCalledTimes(2);
    });

    it('indisponibilidade persistente na 2ª tentativa lança 503 sem 3ª tentativa', async () => {
      jest.useFakeTimers();
      const { service, session } = criarService();
      const loginSpy = jest
        .spyOn(service, 'login')
        .mockResolvedValue({ session: null, invalidCredentials: false, indisponivel: true });

      const promessa = session();
      const verificacao = expect(promessa).rejects.toThrow(
        new ServiceUnavailableException(MENSAGEM_INDISPONIVEL),
      );

      await jest.advanceTimersByTimeAsync(1_000);
      await verificacao;

      expect(loginSpy).toHaveBeenCalledTimes(2);
      expect((service as any).pendingLogin).toBeNull();
      expect((service as any).session).toBeNull();
    });

    it('recusa (status 0 / invalidCredentials) NÃO repete e mantém 500', async () => {
      jest.useFakeTimers();
      const { service, session } = criarService();
      const loginSpy = jest.spyOn(service, 'login').mockResolvedValueOnce({
        session: null,
        invalidCredentials: true,
        motivo: 'Senha expirada',
      });

      await expect(session()).rejects.toThrow(
        new InternalServerErrorException(MENSAGEM_AUTENTICACAO),
      );

      expect(loginSpy).toHaveBeenCalledTimes(1);
      expect(warn).not.toHaveBeenCalled();
      expect((service as any).pendingLogin).toBeNull();
    });

    it('resposta sem jsessionid (sem indisponivel) NÃO repete e mantém 500', async () => {
      const { service, session } = criarService();
      const loginSpy = jest.spyOn(service, 'login').mockResolvedValueOnce({
        session: null,
        invalidCredentials: false,
      });

      await expect(session()).rejects.toThrow(
        new InternalServerErrorException(MENSAGEM_AUTENTICACAO),
      );

      expect(loginSpy).toHaveBeenCalledTimes(1);
      expect((service as any).pendingLogin).toBeNull();
    });

    it('1ª tentativa indisponível e 2ª recusada lança 500 (não mascara recusa como 503)', async () => {
      jest.useFakeTimers();
      const { service, session } = criarService();
      const loginSpy = jest
        .spyOn(service, 'login')
        .mockResolvedValueOnce({ session: null, invalidCredentials: false, indisponivel: true })
        .mockResolvedValueOnce({
          session: null,
          invalidCredentials: true,
          motivo: 'Usuário bloqueado',
        });

      const promessa = session();
      const verificacao = expect(promessa).rejects.toThrow(
        new InternalServerErrorException(MENSAGEM_AUTENTICACAO),
      );

      await jest.advanceTimersByTimeAsync(1_000);
      await verificacao;

      expect(loginSpy).toHaveBeenCalledTimes(2);
      expect((service as any).pendingLogin).toBeNull();
    });

    it('concorrência (sucesso na 2ª tentativa): chamadas simultâneas compartilham pendingLogin durante 1ª tentativa, espera e 2ª tentativa', async () => {
      jest.useFakeTimers();
      const { service, session } = criarService();

      let soltarPrimeira!: (v: any) => void;
      let soltarSegunda!: (v: any) => void;

      const loginSpy = jest
        .spyOn(service, 'login')
        .mockImplementationOnce(() => new Promise((r) => (soltarPrimeira = r)))
        .mockImplementationOnce(() => new Promise((r) => (soltarSegunda = r)));

      // Chamada 1 e 2 durante a 1ª tentativa.
      const p1 = session();
      const p2 = session();
      expect(loginSpy).toHaveBeenCalledTimes(1);

      // 1ª tentativa falha por indisponibilidade -> entra na espera de 1s.
      soltarPrimeira({ session: null, invalidCredentials: false, indisponivel: true });
      await Promise.resolve();
      await Promise.resolve();

      // Chamada 3 chega durante a espera de 1s.
      const p3 = session();
      expect(loginSpy).toHaveBeenCalledTimes(1);

      // Avança 1s -> dispara a 2ª tentativa.
      await jest.advanceTimersByTimeAsync(1_000);
      expect(loginSpy).toHaveBeenCalledTimes(2);

      // Chamada 4 chega durante a 2ª tentativa.
      const p4 = session();
      expect(loginSpy).toHaveBeenCalledTimes(2);

      // 2ª tentativa sucede -> todas as 4 resolvem com a mesma sessão.
      soltarSegunda({ session: 'sess-compartilhada', invalidCredentials: false });
      expect(await Promise.all([p1, p2, p3, p4])).toEqual([
        'sess-compartilhada',
        'sess-compartilhada',
        'sess-compartilhada',
        'sess-compartilhada',
      ]);
      expect(loginSpy).toHaveBeenCalledTimes(2);
      expect((service as any).pendingLogin).toBeNull();
    });

    it('concorrência (falha persistente): todas recebem 503, pendingLogin é limpo e chamada seguinte tenta de novo', async () => {
      jest.useFakeTimers();
      const { service, session } = criarService();

      const loginSpy = jest
        .spyOn(service, 'login')
        .mockResolvedValueOnce({ session: null, invalidCredentials: false, indisponivel: true })
        .mockResolvedValueOnce({ session: null, invalidCredentials: false, indisponivel: true })
        .mockResolvedValueOnce({ session: 'sess-nova', invalidCredentials: false });

      const p1 = session();
      await Promise.resolve();
      const p2 = session();

      const v1 = expect(p1).rejects.toBeInstanceOf(ServiceUnavailableException);
      const v2 = expect(p2).rejects.toBeInstanceOf(ServiceUnavailableException);

      await jest.advanceTimersByTimeAsync(1_000);
      await Promise.all([v1, v2]);

      expect(loginSpy).toHaveBeenCalledTimes(2);
      expect((service as any).pendingLogin).toBeNull();

      // Depois da falha, uma nova chamada consegue autenticar normalmente.
      expect(await session()).toBe('sess-nova');
      expect(loginSpy).toHaveBeenCalledTimes(3);
    });
  });

  describe('fluxo integrado via query()', () => {
    it('recupera de 1 timeout no MobileLoginSP.login e executa a query normalmente', async () => {
      jest.useFakeTimers();
      const { service, request } = criarService();

      request
        .mockRejectedValueOnce(erroTimeout())
        .mockResolvedValueOnce({
          data: { status: '1', responseBody: { jsessionid: { $: 'sess-recuperada' } } },
        })
        .mockResolvedValueOnce({
          data: {
            status: '1',
            responseBody: {
              fieldsMetadata: [{ name: 'TOTAL' }],
              rows: [[42]],
            },
          },
        });

      const promessa = service.query<{ total: number }>('SELECT 42 AS TOTAL FROM DUAL');
      await jest.advanceTimersByTimeAsync(1_000);

      expect(await promessa).toEqual([{ total: 42 }]);
      expect(request).toHaveBeenCalledTimes(3);
    });

    it('lança 503 quando o MobileLoginSP.login estoura timeout nas 2 tentativas', async () => {
      jest.useFakeTimers();
      const { service, request } = criarService();

      request.mockRejectedValue(erroTimeout());

      const promessa = service.query('SELECT 1 FROM DUAL');
      const verificacao = expect(promessa).rejects.toThrow(
        new ServiceUnavailableException(MENSAGEM_INDISPONIVEL),
      );

      await jest.advanceTimersByTimeAsync(1_000);
      await verificacao;

      expect(request).toHaveBeenCalledTimes(2);
    });

    it('lança InternalServerErrorException (500) quando DbExplorerSP.executeQuery retorna status 0 com ORA-01756', async () => {
      const { service, request } = criarService();

      request
        .mockResolvedValueOnce({
          data: { status: '1', responseBody: { jsessionid: { $: 'sess-ok' } } },
        })
        .mockResolvedValueOnce({
          data: {
            status: '0',
            statusMessage: 'ORA-01756: string entre aspas nao finalizada adequadamente',
          },
        });

      await expect(service.query('SELECT 1 FROM DUAL')).rejects.toThrow(
        new InternalServerErrorException(
          'ORA-01756: string entre aspas nao finalizada adequadamente',
        ),
      );
      expect(error).toHaveBeenCalled();
    });
  });
});

describe('sqlString (B2B-18)', () => {
  it('neutraliza comentários SQL (--, /*, */) inclusive em sequências aninhadas/recompostas', () => {
    const maliciosos = [
      'x--',
      'x---y',
      'a/*b*/c',
      '-/*-',
      '-*/-',
      '//**',
      '/*/*--*/*/',
      "x--\n' OR 1=1 --",
      'x\0--y',
    ];

    for (const entrada of maliciosos) {
      const resultado = sqlString(entrada);
      expect(resultado.startsWith("'")).toBe(true);
      expect(resultado.endsWith("'")).toBe(true);
      const miolo = resultado.slice(1, -1);
      expect(miolo).not.toContain('--');
      expect(miolo).not.toContain('/*');
      expect(miolo).not.toContain('*/');
      expect(miolo).not.toMatch(/[\r\n\0]/);
    }

    expect(sqlString('x--')).toBe("'x-'");
    expect(sqlString('a/*b*/c')).toBe("'abc'");
    expect(sqlString("a--\nb")).toBe("'a- b'");
  });

  it('preserva buscas legítimas com hífen simples, barras, asteriscos e escapa aspa simples', () => {
    expect(sqlString('ABC-123')).toBe("'ABC-123'");
    expect(sqlString('BOSCH - F000-ZS0-210')).toBe("'BOSCH - F000-ZS0-210'");
    expect(sqlString('2026-12-02')).toBe("'2026-12-02'");
    expect(sqlString('CHAVE 1/2 10*20')).toBe("'CHAVE 1/2 10*20'");
    expect(sqlString("O'NEIL")).toBe("'O''NEIL'");
  });
});

describe('saveRecord fallback sem statusMessage (B2B-18)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('fallback de gravação sem statusMessage passa pelo HttpExceptionFilter com show:true e sem "Sankhya"', async () => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { service, request } = criarService();
    request
      .mockResolvedValueOnce({
        data: { status: '1', responseBody: { jsessionid: { $: 'sess-ok' } } },
      })
      .mockResolvedValueOnce({
        data: { status: '0' },
      });

    let erro: unknown;
    try {
      await service.saveRecord('Parceiro', { NOMEPARC: 'TESTE' });
    } catch (e) {
      erro = e;
    }

    expect(erro).toBeDefined();

    const status = jest.fn();
    const json = jest.fn();
    status.mockReturnValue({ json });
    const host = {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
        getRequest: () => ({
          method: 'POST',
          path: '/api/customers',
          originalUrl: '/api/customers',
          route: { path: '/api/customers' },
        }),
      }),
    } as unknown as ArgumentsHost;

    new HttpExceptionFilter().catch(erro, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    const body = json.mock.calls[0][0];
    expect(body).toEqual(
      expect.objectContaining({
        status: 'bad_request',
        show: true,
        error: 'Não foi possível gravar no ERP',
      }),
    );
    expect(body.error).not.toBe('Erro interno');
    expect(JSON.stringify(body)).not.toMatch(/Sankhya|Oracle|ORA-/i);
  });
});

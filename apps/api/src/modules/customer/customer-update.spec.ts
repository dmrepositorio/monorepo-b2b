import 'reflect-metadata';
import { createServer, IncomingMessage, Server, ServerResponse } from 'http';
import { AddressInfo } from 'net';
import axios from 'axios';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { CustomerController } from './customer.controller';
import { CustomerService } from './customer.service';
import { SankhyaService } from '../sankhya/sankhya.service';
import { SankhyaRepository } from '../sankhya/sankhya.repository';
import { UserPayloadBuilder } from '../auth/user-payload.builder';
import { AcessoService } from '../../common/auth/acesso.service';
import { TokenService } from '../../common/auth/token.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { SessionGuard } from '../../common/auth/session.guard';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { ResponseWrapInterceptor } from '../../common/interceptors/response-wrap.interceptor';
import { PERMISSOES } from '../admin/permissions.catalog';

/**
 * PUT /customers/:codparc contra um Sankhya falso (servidor HTTP local).
 *
 * O SankhyaService é o de verdade, com o axios de verdade: o timeout que o
 * teste provoca é o mesmo que estoura em produção, só que com limite curto
 * para o teste não levar 60s. O ERP falso grava o saveRecord ANTES de
 * responder, como o Sankhya faz quando a resposta é que demora — é o pior
 * caso do reenvio (a alteração entrou, mas o cliente recebeu erro).
 */

const API_KEY = 'chave-de-teste';
const TOKEN = 'token-com-permissao';
const CODPARC = 123;
const MENSAGEM_TIMEOUT =
  'O ERP demorou demais para responder. Tente novamente em instantes.';
const LIMITE_TESTE_MS = 300;

type Parceiro = Record<string, string | number | null>;

function parceiroInicial(): Parceiro {
  return {
    CODPARC,
    NOMEPARC: 'MERCADO TESTE',
    RAZAOSOCIAL: 'MERCADO TESTE LTDA',
    CGC_CPF: '11222333000181',
    EMAIL: 'antigo@exemplo.com',
    CEP: '74000000',
    TIPPESSOA: 'J',
    ATIVO: 'S',
    CLIENTE: 'S',
    FORNECEDOR: 'N',
    CODVEND: 10,
    CODTAB: 1,
    CODREG: 1,
    // Sem chave de endereço: o detalhe não consulta os nomes, e o ERP falso
    // só precisa responder ao TGFPAR.
    CODCID: null,
    CODEND: null,
    CODBAI: null,
    NUMEND: '100',
    COMPLEMENTO: 'SALA 1',
    TELEFONE: '62999990000',
    IDENTINSCESTAD: null,
    OBSERVACOES: 'Entregar pela manhã',
  };
}

/** Sankhya falso: login, executeQuery no TGFPAR e saveRecord do Parceiro. */
function erpFalso() {
  let parceiro = parceiroInicial();
  let atrasoSaveMs = 0;
  const saves: Record<string, string>[] = [];
  const pendentes = new Set<NodeJS.Timeout>();

  const responder = (res: ServerResponse, corpo: unknown) => {
    if (res.destroyed) return;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(corpo));
  };

  const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    let bruto = '';
    req.on('data', (c) => (bruto += c));
    req.on('end', () => {
      const servico = new URL(req.url ?? '/', 'http://erp').searchParams.get('serviceName');
      const corpo = bruto ? JSON.parse(bruto) : {};

      if (servico === 'MobileLoginSP.login') {
        return responder(res, { status: '1', responseBody: { jsessionid: { $: 'sessao-teste' } } });
      }

      if (servico === 'DbExplorerSP.executeQuery') {
        const sql: string = corpo?.requestBody?.sql ?? '';
        const alvo = /codparc\s*=\s*(\d+)/i.exec(sql);
        const achou = /tgfpar/i.test(sql) && alvo && Number(alvo[1]) === CODPARC;
        const campos = Object.keys(parceiro);
        return responder(res, {
          status: '1',
          responseBody: {
            fieldsMetadata: campos.map((name) => ({ name })),
            rows: achou ? [campos.map((c) => parceiro[c])] : [],
          },
        });
      }

      if (servico === 'CRUDServiceProvider.saveRecord') {
        const dataRow = corpo?.requestBody?.dataSet?.dataRow ?? {};
        const campos: Record<string, string> = {};
        for (const [k, v] of Object.entries<any>(dataRow.localFields ?? {})) campos[k] = v.$;
        saves.push(campos);

        // Grava já; o que atrasa é só a resposta.
        parceiro = { ...parceiro, ...campos };
        const envelope = {
          status: '1',
          responseBody: { entities: { entity: { fCODPARC: { $: String(CODPARC) } } } },
        };
        if (!atrasoSaveMs) return responder(res, envelope);
        const t = setTimeout(() => {
          pendentes.delete(t);
          responder(res, envelope);
        }, atrasoSaveMs);
        pendentes.add(t);
        return;
      }

      res.statusCode = 404;
      res.end();
    });
  });

  return {
    server,
    saves,
    get parceiro() {
      return parceiro;
    },
    reset() {
      parceiro = parceiroInicial();
      atrasoSaveMs = 0;
      saves.length = 0;
    },
    lento(ms: number) {
      atrasoSaveMs = ms;
    },
    fechar() {
      pendentes.forEach(clearTimeout);
      server.closeAllConnections?.();
      return new Promise<void>((r) => server.close(() => r()));
    },
  };
}

describe('PUT /customers/:codparc com o ERP normal e lento', () => {
  let app: INestApplication;
  let sankhya: SankhyaService;
  const erp = erpFalso();

  const prisma = {
    users: {
      findUnique: jest.fn(async () => ({
        id: 1n,
        name: 'Teste',
        email: 'teste@exemplo.com',
        role: 'user',
        released: true,
        permissions: [
          { permission: PERMISSOES.CLIENTES_EDITAR },
          { permission: PERMISSOES.CLIENTES_VER },
        ],
        user_integrations: [],
      })),
    },
  };
  const tokens = {
    renovar: jest.fn(async (token: string) =>
      token === TOKEN ? { sid: 'sid-teste', userId: 1n, codvend: null } : null,
    ),
  };
  const acesso = { exigirCliente: jest.fn(async () => undefined) };

  beforeAll(async () => {
    await new Promise<void>((r) => erp.server.listen(0, '127.0.0.1', () => r()));
    const { port } = erp.server.address() as AddressInfo;

    process.env.API_KEY = API_KEY;
    process.env.API_SANKHYA_URL = `http://127.0.0.1:${port}/mge/service.sbr`;
    process.env.SANKHYA_USERNAME = 'tecnico';
    process.env.SANKHYA_PASSWORD = 'senha';

    const modulo = await Test.createTestingModule({
      controllers: [CustomerController],
      providers: [
        CustomerService,
        SankhyaService,
        SankhyaRepository,
        UserPayloadBuilder,
        { provide: AcessoService, useValue: acesso },
        { provide: TokenService, useValue: tokens },
        { provide: PrismaService, useValue: prisma },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    }).compile();

    sankhya = modulo.get(SankhyaService);
    // Mesmo axios e mesmo caminho de erro de produção; só o limite é curto.
    (sankhya as any).http = axios.create({ timeout: LIMITE_TESTE_MS });

    app = modulo.createNestApplication({ logger: false });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
    );
    app.useGlobalInterceptors(new ResponseWrapInterceptor());
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await erp.fechar();
  });

  beforeEach(() => erp.reset());

  const put = (corpo: Record<string, unknown>) =>
    request(app.getHttpServer())
      .put(`/customers/${CODPARC}`)
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${TOKEN}`)
      .send(corpo);

  const get = () =>
    request(app.getHttpServer())
      .get(`/customers/${CODPARC}`)
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${TOKEN}`);

  const alteracao = {
    email: 'novo@exemplo.com',
    phone: '62988887777',
    reference: 'Ao lado da farmácia',
  };

  it('o limite de produção das chamadas ao ERP é 60s', () => {
    const real = new SankhyaService();
    expect((real as any).http.defaults.timeout).toBe(60_000);
  });

  it('ERP normal: grava e a consulta seguinte já traz o dado alterado', async () => {
    const res = await put(alteracao).expect(200);

    expect(res.body.status).toBe('success');
    expect(res.body.data.email).toBe('novo@exemplo.com');
    expect(res.body.data.telefone).toBe('62988887777');

    const depois = await get().expect(200);
    expect(depois.body.data.email).toBe('novo@exemplo.com');
    expect(depois.body.data.telefone).toBe('62988887777');
    expect(depois.body.data.endereco.referencia).toBe('Ao lado da farmácia');
  });

  it('só manda ao ERP os campos enviados; o resto do cadastro fica como estava', async () => {
    await put({ email: 'novo@exemplo.com' }).expect(200);

    expect(erp.saves).toEqual([{ EMAIL: 'novo@exemplo.com' }]);
    expect(erp.parceiro.TELEFONE).toBe('62999990000');
    expect(erp.parceiro.NOMEPARC).toBe('MERCADO TESTE');
    expect(erp.parceiro.COMPLEMENTO).toBe('SALA 1');
  });

  it('ERP lento além do limite: 504 com a mensagem amigável, não 500', async () => {
    erp.lento(LIMITE_TESTE_MS * 4);

    const res = await put(alteracao);

    expect(res.status).toBe(504);
    expect(res.body).toEqual({
      status: 'exception',
      trace_id: expect.any(String),
      show: false,
      error: MENSAGEM_TIMEOUT,
    });
  });

  it('gravação não se repete sozinha depois do timeout', async () => {
    erp.lento(LIMITE_TESTE_MS * 4);

    await put(alteracao).expect(504);

    expect(erp.saves).toHaveLength(1);
  });

  it('reenviar depois do timeout não corrompe o cadastro', async () => {
    erp.lento(LIMITE_TESTE_MS * 4);
    await put(alteracao).expect(504);
    // Pior caso: o ERP gravou apesar do timeout.
    const aposTimeout = { ...erp.parceiro };

    erp.lento(0);
    const res = await put(alteracao).expect(200);

    // O reenvio é o mesmo valor absoluto: o cadastro termina igual a ter
    // gravado uma vez só.
    expect(erp.saves).toHaveLength(2);
    expect(erp.saves[1]).toEqual(erp.saves[0]);
    expect(erp.parceiro).toEqual(aposTimeout);

    // A referência não duplica e o OBSERVACOES do ERP continua lá.
    expect(erp.parceiro.OBSERVACOES).toBe(
      'Ponto de referência: Ao lado da farmácia\nEntregar pela manhã',
    );

    // Campos fora do payload não mudaram.
    const inicial = parceiroInicial();
    for (const campo of ['NOMEPARC', 'RAZAOSOCIAL', 'CGC_CPF', 'CEP', 'NUMEND', 'COMPLEMENTO']) {
      expect(erp.parceiro[campo]).toBe(inicial[campo]);
    }

    expect(res.body.data.email).toBe('novo@exemplo.com');
    expect(res.body.data.endereco.referencia).toBe('Ao lado da farmácia');
  });
});

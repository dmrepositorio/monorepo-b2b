import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { CustomerController } from './customer.controller';
import { CustomerService } from './customer.service';
import { ClientesErpService } from '../erp-gateway/clientes-erp.service';
import { ClientesGravacaoService } from '../erp-gateway/clientes-gravacao.service';
import { ClientesEntregaService } from '../erp-gateway/clientes-entrega.service';
import { DatasetSaveService } from '../erp-gateway/dataset-save.service';
import { GatewayError } from '../erp-gateway/gateway.client';
import type { ConsultaLR } from '../erp-gateway/load-records.service';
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
 * PUT /customers/:codparc contra um ERP falso no nível da API Gateway: o
 * loadRecords lê o parceiro e o DatasetSP.save (POST no Gateway) grava. O
 * ERP falso grava ANTES de falhar, como o Sankhya faz quando a resposta é
 * que se perde — é o pior caso do reenvio (a alteração entrou, mas o
 * cliente recebeu erro).
 */

const API_KEY = 'chave-de-teste';
const TOKEN = 'token-com-permissao';
const CODPARC = 123;
const MENSAGEM_SEM_RESPOSTA = 'O ERP não respondeu; tente de novo.';

type Parceiro = Record<string, string | null>;

function parceiroInicial(): Parceiro {
  return {
    CODPARC: String(CODPARC),
    NOMEPARC: 'MERCADO TESTE',
    RAZAOSOCIAL: 'MERCADO TESTE LTDA',
    CGC_CPF: '11222333000181',
    EMAIL: 'antigo@exemplo.com',
    EMAILNFE: null,
    CEP: '74000000',
    TIPPESSOA: 'J',
    ATIVO: 'S',
    CLIENTE: 'S',
    FORNECEDOR: 'N',
    CODVEND: '10',
    CODTAB: '1',
    CODREG: '1',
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

/** ERP falso: loadRecords do Parceiro e DatasetSP.save (pelo POST do Gateway). */
function erpFalso() {
  let parceiro = parceiroInicial();
  let semResposta = false;
  const saves: Record<string, string>[] = [];

  const lr = {
    primeiro: jest.fn(async (c: ConsultaLR) => {
      const alvo = Number(c.parametros?.[0]?.valor);
      if (c.entidade !== 'Parceiro' || alvo !== CODPARC) return null;
      return { ...parceiro };
    }),
  };

  const gateway = {
    post: jest.fn(async (_caminho: string, corpo: any) => {
      const { fields, records } = corpo.requestBody;
      const [{ values }] = records;
      const campos: Record<string, string> = {};
      fields.forEach((f: string, i: number) => {
        if (values[String(i)] !== undefined) campos[f] = values[String(i)];
      });
      saves.push(campos);
      // Grava já; o que se perde é só a resposta.
      parceiro = { ...parceiro, ...campos };
      if (semResposta) {
        throw new GatewayError(0, 'SEM_RESPOSTA', null, 'Gateway não respondeu: timeout');
      }
      return {
        status: '1',
        responseBody: { result: [fields.map((f: string) => parceiro[f] ?? null)] },
      };
    }),
  };

  return {
    lr,
    gateway,
    saves,
    get parceiro() {
      return parceiro;
    },
    reset() {
      parceiro = parceiroInicial();
      semResposta = false;
      saves.length = 0;
      gateway.post.mockClear();
    },
    semResposta() {
      semResposta = true;
    },
    responde() {
      semResposta = false;
    },
  };
}

describe('PUT /customers/:codparc pela API Gateway, com o ERP normal e sem resposta', () => {
  let app: INestApplication;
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
    process.env.API_KEY = API_KEY;

    const ds = new DatasetSaveService(erp.gateway as any);
    const modulo = await Test.createTestingModule({
      controllers: [CustomerController],
      providers: [
        CustomerService,
        UserPayloadBuilder,
        {
          provide: ClientesErpService,
          useValue: new ClientesErpService(prisma as any, erp.lr as any),
        },
        {
          provide: ClientesGravacaoService,
          useValue: new ClientesGravacaoService(erp.gateway as any, erp.lr as any, ds),
        },
        { provide: ClientesEntregaService, useValue: {} },
        { provide: AcessoService, useValue: acesso },
        { provide: TokenService, useValue: tokens },
        { provide: PrismaService, useValue: prisma },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    }).compile();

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

  it('só manda ao ERP os campos enviados (DatasetSP.save com a chave); o resto fica como estava', async () => {
    await put({ email: 'novo@exemplo.com' }).expect(200);

    expect(erp.saves).toEqual([{ EMAIL: 'novo@exemplo.com' }]);
    const corpo = erp.gateway.post.mock.calls[0][1];
    expect(corpo.serviceName).toBe('DatasetSP.save');
    expect(corpo.requestBody.records[0].pk).toEqual({ CODPARC: String(CODPARC) });
    expect(erp.parceiro.TELEFONE).toBe('62999990000');
    expect(erp.parceiro.NOMEPARC).toBe('MERCADO TESTE');
    expect(erp.parceiro.COMPLEMENTO).toBe('SALA 1');
  });

  it('cliente inexistente: 404 sem gravar', async () => {
    erp.lr.primeiro.mockResolvedValueOnce(null);
    await put(alteracao).expect(404);
    expect(erp.saves).toHaveLength(0);
  });

  it('ERP sem resposta: 503 com mensagem amigável, não 500', async () => {
    erp.semResposta();

    const res = await put(alteracao);

    expect(res.status).toBe(503);
    expect(res.body.error).toBe(MENSAGEM_SEM_RESPOSTA);
    expect(JSON.stringify(res.body)).not.toMatch(/Gateway não respondeu|timeout/i);
  });

  it('gravação não se repete sozinha depois da falha', async () => {
    erp.semResposta();

    await put(alteracao).expect(503);

    expect(erp.saves).toHaveLength(1);
  });

  it('reenviar depois da falha não corrompe o cadastro', async () => {
    erp.semResposta();
    await put(alteracao).expect(503);
    // Pior caso: o ERP gravou apesar da falha.
    const aposFalha = { ...erp.parceiro };

    erp.responde();
    const res = await put(alteracao).expect(200);

    // O reenvio é o mesmo valor absoluto: o cadastro termina igual a ter
    // gravado uma vez só.
    expect(erp.saves).toHaveLength(2);
    expect(erp.saves[1]).toEqual(erp.saves[0]);
    expect(erp.parceiro).toEqual(aposFalha);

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

import { BadRequestException } from '@nestjs/common';
import {
  ARMAZENAMENTO,
  ArmazenamentoConfigService,
  endpointDoEnv,
  validarEndpoint,
} from './armazenamento-config.service';
import { ArmazenamentoPainelService } from './armazenamento-painel.service';

/** Prisma de mentira: só a tabela `settings`, em memória. */
function prismaFalso(inicial: Record<string, string> = {}) {
  const tabela = new Map(Object.entries(inicial));
  const prisma = {
    tabela,
    settings: {
      findMany: jest.fn(async ({ where }: any) =>
        [...tabela.entries()]
          .filter(([chave]) => where.chave.in.includes(chave))
          .map(([chave, valor]) => ({ chave, valor })),
      ),
      findUnique: jest.fn(async ({ where }: any) =>
        tabela.has(where.chave)
          ? { chave: where.chave, valor: tabela.get(where.chave) }
          : null,
      ),
      upsert: jest.fn(async ({ where, create }: any) => {
        tabela.set(where.chave, create.valor);
      }),
      deleteMany: jest.fn(async ({ where }: any) => {
        tabela.delete(where.chave);
      }),
    },
    $transaction: jest.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
  };
  return prisma;
}

const ENV_ORIGINAL = { ...process.env };
const VARIAVEIS = [
  'MINIO_ENDPOINT',
  'MINIO_PORT',
  'MINIO_USE_SSL',
  'MINIO_REGION',
  'MINIO_PATH_STYLE',
  'MINIO_ACCESS_KEY',
  'MINIO_SECRET_KEY',
  'PRODUTO_IMG_BASE_URL',
  'PRODUTO_IMG_BUCKET',
  'PRODUTO_IMG_PREFIX',
];

beforeEach(() => {
  for (const v of VARIAVEIS) delete process.env[v];
});
afterAll(() => {
  process.env = ENV_ORIGINAL;
});

const PAINEL_SILO = {
  [ARMAZENAMENTO.endpoint]: 'https://s3.vendarapida.cloud',
  [ARMAZENAMENTO.regiao]: 'us-east-1',
  [ARMAZENAMENTO.path_style]: 'true',
  [ARMAZENAMENTO.access_key]: 'b2b-fotos',
  [ARMAZENAMENTO.secret_key]: 'segredo',
  [ARMAZENAMENTO.bucket_produtos]: 'produtos',
  [ARMAZENAMENTO.prefixo_produtos]: 'Img_Produtos/',
};

describe('endereço do S3', () => {
  it('monta o endereço a partir do MINIO_* antigo', () => {
    expect(endpointDoEnv({ MINIO_ENDPOINT: 'minio', MINIO_PORT: '9000' })).toBe(
      'http://minio:9000',
    );
    expect(
      endpointDoEnv({ MINIO_ENDPOINT: 's3.exemplo.com', MINIO_PORT: '443', MINIO_USE_SSL: 'true' }),
    ).toBe('https://s3.exemplo.com');
    expect(endpointDoEnv({ MINIO_ENDPOINT: 'https://s3.exemplo.com/' })).toBe(
      'https://s3.exemplo.com',
    );
    expect(endpointDoEnv({})).toBeNull();
  });

  it('recusa endereço com pasta ou sem http', () => {
    expect(validarEndpoint('https://s3.exemplo.com/')).toBe('https://s3.exemplo.com');
    expect(() => validarEndpoint('ftp://s3.exemplo.com')).toThrow();
    expect(() => validarEndpoint('https://s3.exemplo.com/produtos')).toThrow();
    expect(() => validarEndpoint('s3.exemplo.com')).toThrow();
  });
});

describe('ArmazenamentoConfigService', () => {
  it('sem painel e sem .env: sem conexão', async () => {
    const svc = new ArmazenamentoConfigService(prismaFalso() as any);
    const c = await svc.config();
    expect(c.conexao).toBeNull();
    expect(c.origem).toBeNull();
    expect(await svc.cliente()).toBeNull();
  });

  it('usa o .env quando o painel está vazio', async () => {
    Object.assign(process.env, {
      MINIO_ENDPOINT: 's3.vendarapida.cloud',
      MINIO_PORT: '443',
      MINIO_USE_SSL: 'true',
      MINIO_ACCESS_KEY: 'b2b-fotos',
      MINIO_SECRET_KEY: 'segredo',
      PRODUTO_IMG_BASE_URL: 'https://s3.vendarapida.cloud',
      PRODUTO_IMG_BUCKET: 'produtos',
      PRODUTO_IMG_PREFIX: 'Img_Produtos/',
    });
    const svc = new ArmazenamentoConfigService(prismaFalso() as any);
    const c = await svc.config();
    expect(c.origem).toBe('env');
    expect(c.conexao).toMatchObject({
      endpoint: 'https://s3.vendarapida.cloud',
      regiao: 'us-east-1',
      pathStyle: true,
      accessKey: 'b2b-fotos',
    });
    expect(svc.urlFoto(c.produtos, 'Img_Produtos/240_1.png')).toBe(
      'https://s3.vendarapida.cloud/produtos/Img_Produtos/240_1.png',
    );
    expect(await svc.cliente()).not.toBeNull();
  });

  it('o painel manda na conexão inteira, mesmo com .env', async () => {
    Object.assign(process.env, {
      MINIO_ENDPOINT: 'minio-antigo',
      MINIO_ACCESS_KEY: 'antiga',
      MINIO_SECRET_KEY: 'antiga',
    });
    const svc = new ArmazenamentoConfigService(prismaFalso(PAINEL_SILO) as any);
    const c = await svc.config();
    expect(c.origem).toBe('painel');
    expect(c.conexao).toEqual({
      endpoint: 'https://s3.vendarapida.cloud',
      regiao: 'us-east-1',
      pathStyle: true,
      accessKey: 'b2b-fotos',
      secretKey: 'segredo',
    });
    // Sem link público no painel nem no .env: o próprio S3, path-style.
    expect(svc.urlFoto(c.produtos, 'Img_Produtos/240_1.png')).toBe(
      'https://s3.vendarapida.cloud/produtos/Img_Produtos/240_1.png',
    );
  });

  it('link público do painel vale como está (CDN, domínio próprio)', async () => {
    const svc = new ArmazenamentoConfigService(
      prismaFalso({
        ...PAINEL_SILO,
        [ARMAZENAMENTO.url_publica_produtos]: 'https://cdn.empresa.com/fotos',
      }) as any,
    );
    const c = await svc.config();
    expect(svc.urlFoto(c.produtos, 'Img_Produtos/240_2.png')).toBe(
      'https://cdn.empresa.com/fotos/240_2.png',
    );
  });

  it('guarda a leitura e relê depois de invalidar', async () => {
    const prisma = prismaFalso(PAINEL_SILO);
    const svc = new ArmazenamentoConfigService(prisma as any);
    await svc.config();
    await svc.config();
    expect(prisma.settings.findMany).toHaveBeenCalledTimes(1);
    svc.invalidar();
    await svc.config();
    expect(prisma.settings.findMany).toHaveBeenCalledTimes(2);
  });
});

describe('ArmazenamentoPainelService', () => {
  function montar(inicial: Record<string, string> = {}) {
    const prisma = prismaFalso(inicial);
    const config = new ArmazenamentoConfigService(prisma as any);
    return { prisma, config, painel: new ArmazenamentoPainelService(prisma as any, config) };
  }

  it('nunca devolve a chave secreta', async () => {
    const { painel } = montar(PAINEL_SILO);
    const v = await painel.ver();
    expect(v).toMatchObject({
      origem: 'painel',
      endpoint: 'https://s3.vendarapida.cloud',
      access_key: 'b2b-fotos',
      secret_configurada: true,
      exemplo_foto: 'https://s3.vendarapida.cloud/produtos/Img_Produtos/240_1.png',
    });
    expect(JSON.stringify(v)).not.toContain('segredo');
  });

  it('grava a conexão e normaliza a pasta', async () => {
    const { painel, prisma } = montar();
    await painel.salvar({
      endpoint: 'https://s3.vendarapida.cloud/',
      access_key: 'b2b-fotos',
      secret_key: 'segredo',
      bucket_produtos: 'produtos',
      prefixo_produtos: 'Img_Produtos',
    });
    expect(prisma.tabela.get(ARMAZENAMENTO.endpoint)).toBe('https://s3.vendarapida.cloud');
    expect(prisma.tabela.get(ARMAZENAMENTO.prefixo_produtos)).toBe('Img_Produtos/');
    expect(prisma.tabela.get(ARMAZENAMENTO.secret_key)).toBe('segredo');
  });

  it('chave secreta vazia mantém a gravada', async () => {
    const { painel, prisma } = montar(PAINEL_SILO);
    await painel.salvar({ endpoint: 'https://s3.vendarapida.cloud', access_key: 'b2b-fotos' });
    expect(prisma.tabela.get(ARMAZENAMENTO.secret_key)).toBe('segredo');
  });

  it('exige a chave secreta na primeira gravação', async () => {
    const { painel } = montar();
    await expect(
      painel.salvar({ endpoint: 'https://s3.vendarapida.cloud', access_key: 'b2b-fotos' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('endereço vazio apaga a conexão do painel', async () => {
    const { painel, prisma } = montar(PAINEL_SILO);
    await painel.salvar({ endpoint: '' });
    expect(prisma.tabela.has(ARMAZENAMENTO.endpoint)).toBe(false);
    expect(prisma.tabela.has(ARMAZENAMENTO.secret_key)).toBe(false);
  });

  it('recusa bucket e link inválidos', async () => {
    const { painel } = montar(PAINEL_SILO);
    await expect(painel.salvar({ bucket_produtos: 'Produtos_X' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      painel.salvar({ url_publica_produtos: 'javascript:alert(1)' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  describe('teste de ponta a ponta', () => {
    function comCliente(cliente: any, statusLink = 200) {
      const m = montar(PAINEL_SILO);
      jest.spyOn(m.config, 'cliente').mockResolvedValue(cliente);
      const fetchOriginal = global.fetch;
      global.fetch = jest.fn(async () => ({ ok: statusLink === 200, status: statusLink })) as any;
      return { ...m, restaurar: () => (global.fetch = fetchOriginal) };
    }

    it('envia, abre o link sem login e apaga', async () => {
      const cliente = {
        bucketExists: jest.fn(async () => true),
        putObject: jest.fn(async () => ({})),
        removeObject: jest.fn(async () => undefined),
      };
      const { painel, restaurar } = comCliente(cliente);
      const r = await painel.testar();
      restaurar();

      expect(r.ok).toBe(true);
      expect(r.url).toBe('https://s3.vendarapida.cloud/produtos/Img_Produtos/999999999_1.png');
      expect(cliente.putObject).toHaveBeenCalledWith(
        'produtos',
        'Img_Produtos/999999999_1.png',
        expect.any(Buffer),
        expect.any(Number),
        { 'Content-Type': 'image/png' },
      );
      expect(cliente.removeObject).toHaveBeenCalledWith('produtos', 'Img_Produtos/999999999_1.png');
    });

    it('link fechado falha, mas apaga a foto mesmo assim', async () => {
      const cliente = {
        bucketExists: jest.fn(async () => true),
        putObject: jest.fn(async () => ({})),
        removeObject: jest.fn(async () => undefined),
      };
      const { painel, restaurar } = comCliente(cliente, 403);
      const r = await painel.testar();
      restaurar();

      expect(r.ok).toBe(false);
      expect(r.etapas.find((e) => e.etapa.startsWith('Link'))?.detalhe).toBe('Respondeu 403.');
      expect(cliente.removeObject).toHaveBeenCalled();
    });

    it('sem conexão, para na primeira etapa', async () => {
      const { painel, restaurar } = comCliente(null);
      const r = await painel.testar();
      restaurar();
      expect(r.ok).toBe(false);
      expect(r.etapas).toEqual([
        { etapa: 'Conexão', ok: false, detalhe: 'Nenhuma conexão configurada.' },
      ]);
    });
  });
});

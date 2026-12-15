import {
  ErpFotosService,
  FOTOS_ERP,
  colunasPedacos,
  montarLotes,
  origemErp,
  tipoImagem,
} from './erp-fotos.service';

const URL_ORIGINAL = process.env.API_SANKHYA_URL;
beforeEach(() => {
  process.env.API_SANKHYA_URL = 'http://erp-a.exemplo.com:8380/mge/service.sbr';
});
afterAll(() => {
  process.env.API_SANKHYA_URL = URL_ORIGINAL;
});

const PNG = (n: number) =>
  Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(n - 8, 7)]);
const JPEG = (n: number) =>
  Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.alloc(n - 4, 3)]);

/** ERP de mentira: TGFPRO com IMAGEM, respondendo às consultas do serviço. */
function erpFalso(fotos: Record<number, { arquivo: Buffer; alterado: string }>) {
  const consultas: string[] = [];
  const responder = async (sql: string) => {
    consultas.push(sql);
    if (/FROM DUAL/.test(sql)) return [{ agora: '20261214120000' }];
    if (/GETLENGTH/.test(sql)) {
      const depois = Number(sql.match(/CODPROD > (\d+)/)![1]);
      const marco = sql.match(/TO_DATE\('(\d{14})'/)?.[1];
      return Object.entries(fotos)
        .filter(([cod]) => Number(cod) > depois)
        .filter(([, f]) => !marco || f.alterado >= marco.slice(0, 10))
        .map(([cod, f]) => ({
          codprod: Number(cod),
          bytes: f.arquivo.length,
          alterado: f.alterado,
        }));
    }
    // Pedaços: colunas Cn a partir de um deslocamento.
    const cols = [...sql.matchAll(/SUBSTR\(IMAGEM, 2000, (\d+)\)\) C(\d+)/g)];
    const codigos = sql.match(/CODPROD (?:IN \(([^)]+)\)|= (\d+))/)!;
    const lista = (codigos[1] ?? codigos[2]).split(',').map((c) => Number(c));
    return lista
      .filter((c) => fotos[c])
      .map((c) => {
        const linha: Record<string, unknown> = { codprod: c };
        for (const [, inicio, i] of cols) {
          const parte = fotos[c].arquivo.subarray(Number(inicio) - 1, Number(inicio) - 1 + 2000);
          linha[`c${i}`] = parte.length ? parte.toString('hex').toUpperCase() : null;
        }
        return linha;
      });
  };
  return {
    consultas,
    loginSuspenso: false,
    query: jest.fn(responder),
    queryFirst: jest.fn(async (sql: string) => (await responder(sql))[0] ?? null),
  };
}

function prismaFalso() {
  const settings = new Map<string, string>();
  const erpFotos = new Map<number, any>();
  const imagens = new Map<string, any>();
  return {
    settings_: settings,
    erpFotos_: erpFotos,
    imagens_: imagens,
    settings: {
      findUnique: jest.fn(async ({ where }: any) =>
        settings.has(where.chave)
          ? { chave: where.chave, valor: settings.get(where.chave), updated_at: new Date() }
          : null,
      ),
      findMany: jest.fn(async ({ where }: any) =>
        where.chave.in
          .filter((k: string) => settings.has(k))
          .map((k: string) => ({ chave: k, valor: settings.get(k) })),
      ),
      upsert: jest.fn(async ({ where, create }: any) => {
        settings.set(where.chave, create.valor);
      }),
    },
    erp_fotos: {
      findMany: jest.fn(async ({ where }: any) =>
        [...erpFotos.values()].filter((f) => f.erp === where.erp),
      ),
      count: jest.fn(
        async ({ where }: any) =>
          [...erpFotos.values()].filter((f) => f.erp === where.erp && f.object_key).length,
      ),
      upsert: jest.fn(async ({ where, create }: any) => {
        erpFotos.set(where.codprod, create);
      }),
    },
    product_images: {
      upsert: jest.fn(async ({ create }: any) => {
        imagens.set(`${create.codprod}_${create.indice}`, create);
      }),
    },
  };
}

function montar(fotos: Parameters<typeof erpFalso>[0]) {
  const erp = erpFalso(fotos);
  const prisma = prismaFalso();
  prisma.settings_.set(FOTOS_ERP.ativo, 'true');
  const enviados = new Map<string, { arquivo: Buffer; meta: any }>();
  const cliente = {
    putObject: jest.fn(async (_b: string, chave: string, arquivo: Buffer, _n: number, meta: any) => {
      enviados.set(chave, { arquivo, meta });
    }),
  };
  const armazenamento = {
    cliente: jest.fn(async () => cliente),
    config: jest.fn(async () => ({
      produtos: { bucket: 'produtos', prefixo: 'Img_Produtos/', urlPublica: null },
    })),
  };
  const servico = new ErpFotosService(prisma as any, erp as any, armazenamento as any);
  return { servico, erp, prisma, enviados, cliente };
}

describe('funções da cópia de fotos do ERP', () => {
  it('reconhece o tipo pelo começo do arquivo', () => {
    expect(tipoImagem(PNG(20))).toBe('image/png');
    expect(tipoImagem(JPEG(20))).toBe('image/jpeg');
    expect(tipoImagem(Buffer.from('GIF89a......'))).toBe('image/gif');
    expect(tipoImagem(Buffer.from('BM....'))).toBe('image/bmp');
    expect(tipoImagem(Buffer.from('não é imagem'))).toBeNull();
    expect(tipoImagem(Buffer.alloc(0))).toBeNull();
  });

  it('identifica o ERP pelo endereço, sem /service.sbr', () => {
    process.env.API_SANKHYA_URL = 'http://ERP-A.exemplo.com:8380/mge/service.sbr';
    expect(origemErp()).toBe('http://erp-a.exemplo.com:8380/mge');
    process.env.API_SANKHYA_URL = '';
    expect(origemErp()).toBeNull();
  });

  it('pede os pedaços de 2000 bytes a partir do deslocamento certo', () => {
    expect(colunasPedacos(0, 2)).toBe(
      'RAWTOHEX(DBMS_LOB.SUBSTR(IMAGEM, 2000, 1)) C0, RAWTOHEX(DBMS_LOB.SUBSTR(IMAGEM, 2000, 2001)) C1',
    );
    expect(colunasPedacos(50, 1)).toBe('RAWTOHEX(DBMS_LOB.SUBSTR(IMAGEM, 2000, 100001)) C0');
  });

  it('junta até 10 fotos pequenas por consulta e deixa a grande sozinha', () => {
    const c = (codprod: number, bytes: number) => ({ codprod, bytes, alterado: null });
    const lotes = montarLotes([
      ...Array.from({ length: 12 }, (_, i) => c(i + 1, 20_000)),
      c(99, 300_000),
    ]);
    expect(lotes.map((l) => l.length)).toEqual([10, 1, 2]);
    expect(lotes[1][0].codprod).toBe(99);
  });
});

describe('ErpFotosService.sincronizar', () => {
  it('copia as fotos inteiras com o tipo real e põe no índice', async () => {
    const { servico, enviados, prisma } = montar({
      240: { arquivo: PNG(21_287), alterado: '20261201101010' },
      70271: { arquivo: JPEG(5_000), alterado: '20261201101010' },
    });

    const s = await servico.sincronizar();

    expect(s).toMatchObject({ analisadas: 2, copiadas: 2, pendentes: 0, completa: true, erro: null });
    const foto = enviados.get('Img_Produtos/240_1.png')!;
    expect(foto.arquivo.equals(PNG(21_287))).toBe(true);
    expect(foto.meta).toEqual({ 'Content-Type': 'image/png' });
    expect(enviados.get('Img_Produtos/70271_1.png')!.meta['Content-Type']).toBe('image/jpeg');
    expect(prisma.imagens_.get('240_1')).toMatchObject({ object_key: 'Img_Produtos/240_1.png', bytes: 21_287 });
    expect(prisma.settings_.get(FOTOS_ERP.marco)).toBe('20261214120000');
  });

  it('não envia de novo o que não mudou e usa o marco na rodada seguinte', async () => {
    const { servico, cliente, erp } = montar({
      240: { arquivo: PNG(3_000), alterado: '20261201101010' },
    });
    await servico.sincronizar();
    cliente.putObject.mockClear();
    erp.consultas.length = 0;

    const s = await servico.sincronizar();

    expect(cliente.putObject).not.toHaveBeenCalled();
    expect(s.copiadas).toBe(0);
    expect(erp.consultas.find((q) => /GETLENGTH/.test(q))).toMatch(
      /DTALTER >= TO_DATE\('20261214120000'/,
    );
  });

  it('varredura completa sem mudança no ERP também não envia nada', async () => {
    const { servico, cliente, prisma } = montar({
      240: { arquivo: PNG(3_000), alterado: '20261201101010' },
    });
    await servico.sincronizar();
    prisma.settings_.delete(FOTOS_ERP.completa);
    cliente.putObject.mockClear();

    const s = await servico.sincronizar();

    expect(s).toMatchObject({ analisadas: 1, copiadas: 0, pendentes: 0 });
    expect(cliente.putObject).not.toHaveBeenCalled();
  });

  it('foto grande vem em várias consultas e chega inteira', async () => {
    const grande = PNG(250_000);
    const { servico, enviados, erp } = montar({
      5: { arquivo: grande, alterado: '20261201101010' },
    });

    await servico.sincronizar();

    expect(enviados.get('Img_Produtos/5_1.png')!.arquivo.equals(grande)).toBe(true);
    const pedacos = erp.consultas.filter((q) => /CODPROD = 5/.test(q));
    expect(pedacos).toHaveLength(3);
  });

  it('com limite, copia parte e deixa o resto pendente, sem marco', async () => {
    const fotos = Object.fromEntries(
      Array.from({ length: 25 }, (_, i) => [i + 1, { arquivo: PNG(100), alterado: '20261201101010' }]),
    );
    const { servico, prisma } = montar(fotos);

    const s = await servico.sincronizar(12);

    expect(s).toMatchObject({ copiadas: 12, pendentes: 13, completa: false });
    expect(prisma.settings_.has(FOTOS_ERP.marco)).toBe(false);

    const s2 = await servico.sincronizar(100);
    expect(s2).toMatchObject({ copiadas: 13, pendentes: 0, completa: true });
  });

  it('arquivo que não é imagem não sobe e não é tentado de novo', async () => {
    const { servico, cliente, prisma } = montar({
      7: { arquivo: Buffer.from('texto qualquer'), alterado: '20261201101010' },
    });

    const s = await servico.sincronizar();

    expect(s.invalidas).toBe(1);
    expect(cliente.putObject).not.toHaveBeenCalled();
    expect(prisma.erpFotos_.get(7)).toMatchObject({ object_key: null });
    expect((await servico.sincronizar()).invalidas).toBe(0);
  });

  it('com o login do ERP suspenso não consulta nada', async () => {
    const { servico, erp } = montar({ 1: { arquivo: PNG(100), alterado: '1' } });
    erp.loginSuspenso = true;

    await expect(servico.sincronizar()).rejects.toThrow(/suspenso/);
    expect(erp.query).not.toHaveBeenCalled();
    expect((await servico.ver()).ultima.erro).toMatch(/suspenso/);
  });

  it('trocar de ERP recomeça: copia de novo mesmo com código e tamanho iguais', async () => {
    const { servico, cliente, erp, prisma } = montar({
      240: { arquivo: PNG(3_000), alterado: '20261201101010' },
    });
    await servico.sincronizar();
    expect(prisma.erpFotos_.get(240).erp).toBe('http://erp-a.exemplo.com:8380/mge');

    process.env.API_SANKHYA_URL = 'http://erp-b.exemplo.com:8180/mge';
    cliente.putObject.mockClear();
    erp.consultas.length = 0;
    const s = await servico.sincronizar();

    expect(s.copiadas).toBe(1);
    expect(cliente.putObject).toHaveBeenCalledTimes(1);
    // Marco do ERP anterior não vale: varredura completa.
    expect(erp.consultas.find((q) => /GETLENGTH/.test(q))).not.toMatch(/DTALTER >=/);
    expect(prisma.erpFotos_.get(240).erp).toBe('http://erp-b.exemplo.com:8180/mge');
    expect((await servico.ver()).total_copiadas).toBe(1);
  });

  it('sem ERP configurado não faz nada', async () => {
    const { servico, erp } = montar({ 1: { arquivo: PNG(100), alterado: '1' } });
    process.env.API_SANKHYA_URL = '';
    await expect(servico.sincronizar()).rejects.toThrow(/ERP não configurado/);
    expect(erp.query).not.toHaveBeenCalled();
  });

  it('o botão recusa se a cópia estiver desligada', async () => {
    const { servico, prisma } = montar({});
    prisma.settings_.set(FOTOS_ERP.ativo, 'false');
    await expect(servico.iniciar()).rejects.toThrow(/Ligue/);
  });
});

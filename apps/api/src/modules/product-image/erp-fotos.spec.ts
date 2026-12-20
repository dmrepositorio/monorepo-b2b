import {
  _reiniciarGatewayParaTeste,
  definirGateway,
} from '../erp-gateway/gateway-config.store';
import { GatewayError } from '../erp-gateway/gateway.client';
import {
  ErpFotosService,
  FOTOS_ERP,
  agruparCandidatas,
  tipoImagem,
} from './erp-fotos.service';

const GW_A = { ambiente: 'sandbox' as const, clientId: 'cli-a', clientSecret: 's', xToken: 't' };
const GW_B = { ...GW_A, clientId: 'cli-b' };

beforeEach(() => {
  _reiniciarGatewayParaTeste();
  definirGateway(GW_A);
});
afterAll(() => _reiniciarGatewayParaTeste());

const PNG = (n: number) =>
  Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(n - 8, 7)]);
const JPEG = (n: number) =>
  Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.alloc(n - 4, 3)]);

type Img = { nuimg: number; arquivo: Buffer; alterado: string };

/**
 * ERP de mentira pela API Gateway: a entidade ImagemAlternativaProduto no
 * loadRecords e o REST de listagem e download das imagens.
 */
function erpFalso(fotos: Record<number, Img[]>) {
  const expressoes: string[] = [];
  const lr = {
    pagina: jest.fn(async (c: any) => {
      expressoes.push(c.expressao);
      const [codprod, , nuimg, marco] = c.parametros.map((p: any) => p.valor);
      const linhas = Object.entries(fotos)
        .flatMap(([cod, imgs]) =>
          imgs.map((i) => ({ cod: Number(cod), ...i })),
        )
        .filter((i) => i.cod > codprod || (i.cod === codprod && i.nuimg > nuimg))
        // Marco "dd/mm/aaaa ..." contra a data "aaaa-mm-dd" do teste: compara o dia.
        .filter((i) => !marco || i.alterado >= marco.slice(6, 10) + '-' + marco.slice(3, 5) + '-' + marco.slice(0, 2))
        .sort((a, b) => a.cod - b.cod || a.nuimg - b.nuimg);
      const pagina = linhas.slice(0, 50);
      return {
        linhas: pagina.map((i) => ({
          CODPROD: String(i.cod),
          NUIMG: String(i.nuimg),
          DHALTER: i.alterado,
        })),
        temMais: linhas.length > 50,
      };
    }),
  };
  const gateway = {
    get: jest.fn(async (caminho: string) => {
      const cod = Number(caminho.match(/produtos\/(\d+)\//)![1]);
      return {
        codigoProduto: cod,
        imagensAlternativas: (fotos[cod] ?? []).map((i) => ({ codigoImagem: i.nuimg })),
      };
    }),
    baixar: jest.fn(async (caminho: string) => {
      const [, cod, nuimg] = caminho.match(/produtos\/(\d+)\/imagens-alternativas\/(\d+)/)!;
      const img = (fotos[Number(cod)] ?? []).find((i) => i.nuimg === Number(nuimg));
      if (!img) {
        throw new GatewayError(400, 'BAD_REQUEST', 'Arquivo da imagem alternativa nao encontrado no repositorio.', 'x');
      }
      return { conteudo: img.arquivo, tipo: 'image/png', nome: null };
    }),
  };
  return { lr, gateway, expressoes };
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

function montar(fotos: Record<number, Img[]>) {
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
  const servico = new ErpFotosService(
    prisma as any,
    erp.gateway as any,
    erp.lr as any,
    armazenamento as any,
  );
  return { servico, erp, prisma, enviados, cliente };
}

describe('funções da cópia de fotos do ERP', () => {
  it('reconhece o tipo pelo começo do arquivo', () => {
    expect(tipoImagem(PNG(20))).toBe('image/png');
    expect(tipoImagem(JPEG(20))).toBe('image/jpeg');
    expect(tipoImagem(Buffer.from('GIF89a......'))).toBe('image/gif');
    expect(tipoImagem(Buffer.from('não é imagem'))).toBeNull();
  });

  it('junta as imagens de cada produto numa assinatura estável', () => {
    expect(
      agruparCandidatas([
        { CODPROD: '8', NUIMG: '2', DHALTER: 'b' },
        { CODPROD: '5', NUIMG: '1', DHALTER: 'a' },
        { CODPROD: '8', NUIMG: '1', DHALTER: 'c' },
      ]),
    ).toEqual([
      { codprod: 5, assinatura: '1:a' },
      { codprod: 8, assinatura: '1:c,2:b' },
    ]);
  });
});

describe('ErpFotosService.sincronizar (API Gateway)', () => {
  it('copia as imagens com o tipo real, uma chave por imagem, e põe no índice', async () => {
    const { servico, enviados, prisma } = montar({
      5: [{ nuimg: 10, arquivo: PNG(500), alterado: '2026-12-01' }],
      8: [
        { nuimg: 11, arquivo: JPEG(300), alterado: '2026-12-01' },
        { nuimg: 12, arquivo: PNG(200), alterado: '2026-12-01' },
      ],
    });
    const s = await servico.sincronizar();
    expect(s).toMatchObject({ analisadas: 2, copiadas: 2, invalidas: 0, pendentes: 0, completa: true });
    expect([...enviados.keys()].sort()).toEqual([
      'Img_Produtos/5_1.png',
      'Img_Produtos/8_1.png',
      'Img_Produtos/8_2.png',
    ]);
    expect(enviados.get('Img_Produtos/8_1.png')!.meta['Content-Type']).toBe('image/jpeg');
    expect(prisma.imagens_.has('8_2')).toBe(true);
    expect(prisma.erpFotos_.get(8)).toMatchObject({ erp: 'sandbox:cli-a', alterado: '11:2026-12-01,12:2026-12-01' });
    expect(prisma.settings_.get(FOTOS_ERP.marco)).toMatch(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}$/);
  });

  it('não envia de novo o que não mudou e usa o marco na rodada seguinte', async () => {
    const { servico, cliente, erp } = montar({
      5: [{ nuimg: 10, arquivo: PNG(500), alterado: '2026-12-01' }],
    });
    await servico.sincronizar();
    cliente.putObject.mockClear();
    erp.expressoes.length = 0;

    const s = await servico.sincronizar();
    expect(s.copiadas).toBe(0);
    expect(cliente.putObject).not.toHaveBeenCalled();
    expect(erp.expressoes[0]).toMatch(/DHALTER >= TO_DATE/);
    expect(erp.expressoes[0]).toMatch(/ATIVO = 'S'/);
  });

  it('com limite, copia parte e deixa o resto pendente, sem marco', async () => {
    const { servico, prisma } = montar({
      5: [{ nuimg: 1, arquivo: PNG(100), alterado: '2026-12-01' }],
      6: [{ nuimg: 2, arquivo: PNG(100), alterado: '2026-12-01' }],
      7: [{ nuimg: 3, arquivo: PNG(100), alterado: '2026-12-01' }],
    });
    const s = await servico.sincronizar(2);
    expect(s).toMatchObject({ copiadas: 2, pendentes: 1, completa: false });
    expect(prisma.settings_.has(FOTOS_ERP.marco)).toBe(false);
  });

  it('pagina a listagem pelo cursor (CODPROD, NUIMG)', async () => {
    const fotos: Record<number, Img[]> = {};
    for (let c = 1; c <= 120; c++) fotos[c] = [{ nuimg: c, arquivo: PNG(50), alterado: '2026-12-01' }];
    const { servico, erp } = montar(fotos);
    const s = await servico.sincronizar();
    expect(s.analisadas).toBe(120);
    expect(erp.lr.pagina).toHaveBeenCalledTimes(3);
  });

  it('arquivo que não é imagem ou que não baixa não sobe e conta como inválido', async () => {
    const { servico, enviados, prisma, erp } = montar({
      5: [{ nuimg: 1, arquivo: Buffer.from('texto qualquer'), alterado: '2026-12-01' }],
    });
    erp.gateway.baixar.mockRejectedValueOnce(
      new GatewayError(400, 'BAD_REQUEST', 'Arquivo não encontrado', 'x'),
    );
    const s = await servico.sincronizar();
    expect(s).toMatchObject({ copiadas: 0, invalidas: 1 });
    expect(enviados.size).toBe(0);
    expect(prisma.erpFotos_.get(5)).toMatchObject({ object_key: null });
  });

  it('trocar de Gateway recomeça: copia de novo mesmo sem mudança', async () => {
    const { servico, cliente } = montar({
      5: [{ nuimg: 1, arquivo: PNG(100), alterado: '2026-12-01' }],
    });
    await servico.sincronizar();
    definirGateway(GW_B);
    cliente.putObject.mockClear();
    const s = await servico.sincronizar();
    expect(s.copiadas).toBe(1);
    expect(cliente.putObject).toHaveBeenCalledTimes(1);
  });

  it('sem Gateway configurado não consulta nada', async () => {
    const { servico, erp } = montar({});
    _reiniciarGatewayParaTeste();
    await expect(servico.sincronizar()).rejects.toThrow('API Gateway do Sankhya não configurada.');
    expect(erp.lr.pagina).not.toHaveBeenCalled();
  });

  it('o botão recusa se a cópia estiver desligada', async () => {
    const { servico, prisma } = montar({});
    prisma.settings_.set(FOTOS_ERP.ativo, 'false');
    await expect(servico.iniciar()).rejects.toThrow('Ligue a cópia de fotos do ERP antes.');
  });
});

import {
  PainelErpService,
  VALIDADE_PAINEL_MS,
  diasUteisRestantes,
  limitesMes,
  somarDias,
} from './painel-erp.service';
import type { ConsultaLR, LinhaLR } from '../erp-gateway/load-records.service';

const nota = (
  nunota: number,
  tipmov: string,
  status: string,
  dtneg: string,
  valor: number,
  pendente = 'N',
): LinhaLR => ({
  NUNOTA: String(nunota),
  TIPMOV: tipmov,
  STATUSNOTA: status,
  PENDENTE: pendente,
  DTNEG: `${dtneg.slice(8, 10)}/${dtneg.slice(5, 7)}/${dtneg.slice(0, 4)}`,
  VLRNOTA: String(valor),
});

function montar(
  paginas: LinhaLR[][],
  parceiro: LinhaLR | null = null,
  pendentes: LinhaLR[][] = [[]],
) {
  const consultas: ConsultaLR[] = [];
  const lr = {
    pagina: jest.fn(async (c: ConsultaLR, p: number) => {
      consultas.push(c);
      const fonte = c.expressao.includes('TGFVAR') ? pendentes : paginas;
      return { linhas: fonte[p] ?? [], temMais: p < fonte.length - 1 };
    }),
    primeiro: jest.fn(async (c: ConsultaLR) => {
      consultas.push(c);
      return parceiro;
    }),
  };
  const pedidos = {
    listar: jest.fn(async () => [
      { nunota: 9, dtneg: '2026-12-17', vlrnota: 10, statusnota: 'A' },
      { nunota: 8, dtneg: '2026-11-03', vlrnota: 20, statusnota: 'L' },
    ]),
  };
  const svc = new PainelErpService(lr as any, pedidos as any);
  return { svc, lr, pedidos, consultas };
}

describe('PainelErpService.movimentoVendedor', () => {
  it('soma vendas e devoluções confirmadas do mês, pedidos do mês e a fila a faturar', async () => {
    const { svc, consultas } = montar(
      [
        [
          nota(1, 'V', 'L', '2026-12-02', 1000),
          nota(2, 'V', 'L', '2026-12-18', 500.5),
          nota(3, 'D', 'L', '2026-12-10', 200),
          nota(5, 'P', 'L', '2026-12-18', 400, 'S'),
        ],
        [
          // A confirmar: conta como pedido digitado, nunca no realizado.
          nota(6, 'P', 'A', '2026-12-18', 700, 'S'),
          nota(7, 'P', 'L', '2026-12-05', 50),
        ],
      ],
      null,
      // Fila a faturar (consulta própria, com o NOT EXISTS em TGFVAR).
      [[nota(4, 'P', 'L', '2026-11-25', 300, 'S'), nota(5, 'P', 'L', '2026-12-18', 400, 'S')]],
    );

    const m = await svc.movimentoVendedor(9, { ano: 2026, mes: 12 }, '2026-12-18');

    expect(m).toEqual({
      venda_mes: 1500.5,
      venda_dia: 500.5,
      devolucao_mes: 200,
      pedidos_faturar: 700,
      pedidos_hoje: 2,
      pedidos_hoje_valor: 1100,
      pedidos_mes: 3,
      pedidos_mes_valor: 1150,
      lido_em: expect.any(Number),
    });
    // Duas páginas do mês e uma da fila; só campos nativos e parâmetros.
    expect(consultas).toHaveLength(3);
    const [mes, , fila] = consultas;
    expect(mes.entidade).toBe('CabecalhoNota');
    expect(mes.expressao).toContain("this.TIPMOV IN ('V', 'D') AND this.STATUSNOTA = 'L'");
    expect(mes.parametros).toEqual([
      { valor: 9, tipo: 'I' },
      { valor: '01/12/2026', tipo: 'S' },
      { valor: '01/01/2027', tipo: 'S' },
    ]);
    expect(fila.expressao).toContain("this.STATUSNOTA = 'L' AND this.PENDENTE = 'S'");
    expect(fila.expressao).toContain('NOT EXISTS (SELECT 1 FROM TGFVAR VAR WHERE VAR.NUNOTAORIG = this.NUNOTA)');
    expect(fila.parametros).toEqual([
      { valor: 9, tipo: 'I' },
      { valor: '18/11/2026', tipo: 'S' },
    ]);
    for (const c of consultas) expect(c.expressao).not.toMatch(/AD_|FC_|_SOCIAL|SYSDATE/i);
  });

  it('em mês fechado não lê a fila a faturar nem o dia', async () => {
    const { svc, consultas } = montar([
      [nota(1, 'V', 'L', '2026-11-30', 100), nota(2, 'P', 'L', '2026-11-29', 80, 'S')],
    ]);

    const m = await svc.movimentoVendedor(9, { ano: 2026, mes: 11 });

    expect(m).toMatchObject({
      venda_mes: 100,
      venda_dia: 0,
      pedidos_faturar: 0,
      pedidos_hoje: 0,
      pedidos_mes: 1,
      pedidos_mes_valor: 80,
    });
    expect(consultas).toHaveLength(1);
    expect(consultas[0].expressao).not.toContain('TGFVAR');
  });

  it('guarda o resultado por pouco tempo e relê depois', async () => {
    const { svc, lr } = montar([[nota(1, 'V', 'L', '2026-12-02', 10)]]);
    let agora = 1_000;
    svc.agora = () => agora;

    await Promise.all([
      svc.movimentoVendedor(9, { ano: 2026, mes: 12 }, '2026-12-18'),
      svc.movimentoVendedor(9, { ano: 2026, mes: 12 }, '2026-12-18'),
    ]);
    // Uma leitura (mês + fila) para as duas aberturas simultâneas.
    expect(lr.pagina).toHaveBeenCalledTimes(2);

    agora += VALIDADE_PAINEL_MS - 1;
    await svc.movimentoVendedor(9, { ano: 2026, mes: 12 }, '2026-12-18');
    expect(lr.pagina).toHaveBeenCalledTimes(2);

    // Outro vendedor não usa o cache do primeiro.
    await svc.movimentoVendedor(10, { ano: 2026, mes: 12 }, '2026-12-18');
    expect(lr.pagina).toHaveBeenCalledTimes(4);

    agora += 2;
    await svc.movimentoVendedor(9, { ano: 2026, mes: 12 }, '2026-12-18');
    expect(lr.pagina).toHaveBeenCalledTimes(6);
  });

  it('não guarda erro: a próxima abertura tenta de novo', async () => {
    const { svc, lr } = montar([[]]);
    lr.pagina.mockRejectedValueOnce(new Error('ERP fora'));

    await expect(svc.movimentoVendedor(9, { ano: 2026, mes: 12 }, '2026-12-18')).rejects.toThrow(
      'ERP fora',
    );
    await expect(
      svc.movimentoVendedor(9, { ano: 2026, mes: 12 }, '2026-12-18'),
    ).resolves.toMatchObject({ venda_mes: 0 });
  });
});

describe('PainelErpService.resumoCliente', () => {
  it('pedidos do mês, em aberto (a confirmar), limite e os 5 últimos', async () => {
    const { svc, consultas, pedidos } = montar(
      [
        [
          nota(1, 'P', 'L', '2026-12-03', 100),
          nota(2, 'P', 'A', '2026-12-17', 50.25, 'S'),
          // A confirmar de outro mês: em aberto, não comprado no mês.
          nota(3, 'P', 'A', '2026-10-01', 30, 'S'),
        ],
      ],
      { CODPARC: '121', LIMCRED: '5000' },
    );

    const r = await svc.resumoCliente(121, '2026-12-18');

    expect(r).toMatchObject({
      comprado_mes: 150.25,
      pedidos_mes: 2,
      pedidos_abertos: 2,
      valor_aberto: 80.25,
      limite_credito: 5000,
      ultima_compra: '2026-12-17',
    });
    expect(r.ultimos).toHaveLength(2);
    expect(pedidos.listar).toHaveBeenCalledWith({ codparc: 121, limite: 5 });
    expect(consultas[0].expressao).toContain("this.TIPMOV = 'P' AND this.CODPARC = ?");
    expect(consultas[0].parametros).toEqual([
      { valor: 121, tipo: 'I' },
      { valor: '01/12/2026', tipo: 'S' },
    ]);
    expect(consultas[1]).toMatchObject({ entidade: 'Parceiro', campos: 'CODPARC,LIMCRED' });
  });

  it('cliente sem pedido nem limite', async () => {
    const { svc, pedidos } = montar([[]], null);
    pedidos.listar.mockResolvedValueOnce([]);

    const r = await svc.resumoCliente(121, '2026-12-18');

    expect(r).toEqual({
      comprado_mes: 0,
      pedidos_mes: 0,
      pedidos_abertos: 0,
      valor_aberto: 0,
      limite_credito: 0,
      ultima_compra: null,
      ultimos: [],
    });
  });
});

const meta = (codvend: number, prevrec: string | null, codmeta = 1): LinhaLR => ({
  CODMETA: String(codmeta),
  DTREF: '01/06/2025 00:00:00',
  CODVEND: String(codvend),
  PREVREC: prevrec,
});

describe('PainelErpService: metas da TGFMET', () => {
  it('meta do vendedor = soma do PREVREC das linhas dele no mês', async () => {
    const { svc, consultas } = montar([[meta(162, '380000'), meta(162, '20000.5', 2)]]);
    expect(await svc.metaVendedor(162, { ano: 2025, mes: 6 })).toBe(400000.5);
    expect(consultas[0]).toMatchObject({
      entidade: 'Meta',
      campos: 'CODMETA,DTREF,CODVEND,PREVREC',
      parametros: [
        { valor: 162, tipo: 'I' },
        { valor: '01/06/2025', tipo: 'S' },
        { valor: '01/07/2025', tipo: 'S' },
      ],
    });
    expect(consultas[0].expressao).toContain('this.CODVEND = ?');
    expect(consultas[0].expressao).toContain('this.DTREF >= TO_DATE(?');
    expect(consultas[0].expressao).toContain('this.DTREF < TO_DATE(?');
  });

  it('sem linha ou só com PREVREC zero: sem meta (null)', async () => {
    expect(await montar([[]]).svc.metaVendedor(9, { ano: 2026, mes: 12 })).toBeNull();
    expect(await montar([[meta(278, '0'), meta(278, null)]]).svc.metaVendedor(278, { ano: 2026, mes: 12 })).toBeNull();
  });

  it('metas do mês: todos os vendedores com PREVREC > 0, somados e em ordem de código', async () => {
    const { svc, consultas } = montar([
      [meta(162, '380000'), meta(9, '330000'), meta(278, '0')],
      [meta(9, '1000', 2)],
    ]);
    expect(await svc.metasDoMes({ ano: 2025, mes: 6 })).toEqual([
      { codvend: 9, valor: 331000 },
      { codvend: 162, valor: 380000 },
    ]);
    expect(consultas[0].expressao).not.toContain('CODVEND');
    expect(consultas).toHaveLength(2);
  });

  it('usa o cache do painel: a segunda leitura no prazo não vai ao ERP', async () => {
    const { svc, lr } = montar([[meta(162, '380000')]]);
    await svc.metaVendedor(162, { ano: 2025, mes: 6 });
    await svc.metaVendedor(162, { ano: 2025, mes: 6 });
    expect(lr.pagina).toHaveBeenCalledTimes(1);
    svc.agora = () => Date.now() + VALIDADE_PAINEL_MS + 1;
    await svc.metaVendedor(162, { ano: 2025, mes: 6 });
    expect(lr.pagina).toHaveBeenCalledTimes(2);
  });
});

describe('datas do painel', () => {
  it('limites do mês, inclusive dezembro', () => {
    expect(limitesMes({ ano: 2026, mes: 12 })).toEqual({
      inicio: '2026-12-01',
      proximo: '2027-01-01',
    });
    expect(somarDias('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('dias úteis (segunda a sexta) depois de hoje até o fim do mês', () => {
    expect(diasUteisRestantes('2026-12-02')).toBe(21);
    expect(diasUteisRestantes('2026-12-18')).toBe(9);
    expect(diasUteisRestantes('2026-12-31')).toBe(0);
  });
});

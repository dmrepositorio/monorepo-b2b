import { PERMISSOES_KEY } from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { FreteAdminController } from './carrier.controller';
import { CONFIG_FRETE_PADRAO, ConfigFrete, FreteConfigService, lerConfigFrete } from './frete-config.service';
import { RegraFrete } from './frete-proprio';
import { FreteService } from './frete.service';
import { montar as montarBase } from './testing/frete-fixtures';

const REGRA: RegraFrete = {
  id: 7,
  codparctransp: 900,
  descricao: null,
  modalidade: 'Rodoviário',
  coduf: 4,
  codcid: null,
  cep_ini: null,
  cep_fim: null,
  valor_min: 0,
  valor_max: null,
  peso_min: 0,
  peso_max: null,
  valor_fixo: 0,
  percentual: 1.5,
  valor_kg: 0,
  pedagio_100kg: 0,
  minimo: 30,
  gratis_acima: 5000,
  prazo_dias: 2,
  prioridade: 0,
  padrao: false,
  ativo: true,
};

function montar(config: Partial<ConfigFrete>, opts: { semRota?: boolean } = {}) {
  const base = montarBase();
  if (opts.semRota) base.erp.rotasPara.mockResolvedValue([]);
  const erp = Object.assign(base.erp, {
    parceiroDaNota: jest.fn(async () => 121),
    simularNota: jest.fn(async () => ({
      ok: true,
      fretes: [
        { codparc: 500, nome: 'AGUIA', nucfr: 4, tabela: 'AGUIA', vlrfrete: 22.31, tempo: 1, unidtempo: 'DI', eventos: [{ codevento: 1, descricao: 'Frete', valor: 22.31, formula: null }] },
      ],
    })) as jest.Mock,
  });
  const cfg = { ler: jest.fn(async () => ({ ...CONFIG_FRETE_PADRAO, ...config })) };
  const regras = { ativas: jest.fn(async () => [REGRA]) };
  const comercial = {
    transportadoras: jest.fn(async () => [
      { codparc: 900, nomeparc: 'FROTA PROPRIA ', razaosocial: null, cgc_cpf: null },
      { codparc: 500, nomeparc: 'AGUIA', razaosocial: null, cgc_cpf: null },
    ]),
  };
  const svc = new FreteService(base.entrega as any, erp as any, cfg as any, regras as any, comercial as any);
  return { svc, erp, regras };
}

describe('frete: ordem das fontes (painel » Frete » Configuração)', () => {
  it('padrão: Sankhya; frete próprio só quando o Sankhya não tem rota', async () => {
    const { svc, regras } = montar({});
    const r = await svc.calcular(121, 2000);
    expect(r.opcoes.map((o) => o.origem)).toEqual(['sankhya', 'sankhya']);
    expect(regras.ativas).not.toHaveBeenCalled();

    const sem = montar({}, { semRota: true });
    const s = await sem.svc.calcular(121, 2000);
    expect(s.opcoes).toEqual([
      expect.objectContaining({
        codparc: 900,
        nome: 'FROTA PROPRIA',
        vlrfrete: 30,
        cif_fob: 'F',
        minimo_cif: 5000,
        nucfr: null,
        origem: 'proprio',
        regra_id: 7,
        prazo: '2 dias úteis',
        tipo: 'Rodoviário',
      }),
    ]);
    expect(s.sankhya).toEqual({ usado: false, opcoes: [], avisos: [] });
    expect(s.proprio?.usado).toBe(true);
  });

  it("'sempre': junta as transportadoras que o Sankhya não trouxe, em ordem de valor", async () => {
    const { svc } = montar({ proprio: 'sempre' });
    const r = await svc.opcoes(121, 2000);
    expect(r.map((o) => [o.codparc, o.vlrfrete, o.origem])).toEqual([
      [900, 30, 'proprio'],
      [500, 36, 'sankhya'],
      [510, 40, 'sankhya'],
    ]);
  });

  it("'desligado' e Sankhya desligado: só a fonte que sobrou", async () => {
    expect(await montar({ proprio: 'desligado' }, { semRota: true }).svc.opcoes(121, 100)).toEqual([]);
    const r = await montar({ sankhya: false }).svc.opcoes(121, 100);
    expect(r.map((o) => o.origem)).toEqual(['proprio']);
  });

  it("rota sem fórmula no modo 'valor' (estrito do ERP): Valor vazio não dá opção, cai no próprio", async () => {
    const r = await montar({ rotaSemFormula: 'valor' }).svc.calcular(121, 2000);
    expect(r.sankhya?.opcoes).toEqual([]);
    expect(r.opcoes.map((o) => o.origem)).toEqual(['proprio']);
  });

  it('simulação do Sankhya ligada e pedido do cliente: usa o frete do ERP', async () => {
    const { svc, erp } = montar({ simulacaoErp: true });
    const r = await svc.calcular(121, 2000, undefined, { nunota: 3361084 });
    expect(erp.simularNota).toHaveBeenCalledWith(3361084);
    expect(r.opcoes).toEqual([
      expect.objectContaining({ codparc: 500, vlrfrete: 22.31, nucfr: 4, origem: 'sankhya_erp', prazo: '1 dia' }),
    ]);
    expect(r.sankhya).toBeNull();
  });

  it('simulação falhou ou não trouxe tabela: cai nas tabelas calculadas no B2B', async () => {
    const { svc, erp } = montar({ simulacaoErp: true });
    erp.simularNota.mockResolvedValueOnce({ ok: false, erro: 'Erro ao avaliar a fórmula' });
    const r = await svc.calcular(121, 2000, undefined, { nunota: 3361084 });
    expect(r.sankhya_erp).toEqual({ usado: false, ok: false, erro: 'Erro ao avaliar a fórmula', opcoes: [] });
    expect(r.opcoes.map((o) => o.origem)).toEqual(['sankhya', 'sankhya']);
  });

  it('pedido de outro cliente: não consulta o ERP', async () => {
    const { svc, erp } = montar({ simulacaoErp: true });
    erp.parceiroDaNota.mockResolvedValueOnce(999);
    const r = await svc.calcular(121, 2000, undefined, { nunota: 1 });
    expect(erp.simularNota).not.toHaveBeenCalled();
    expect(r.sankhya_erp?.erro).toContain('não é do cliente 121');
  });

  it('simulação desligada: ignora o nunota', async () => {
    const { svc, erp } = montar({});
    await svc.opcoes(121, 2000, undefined, { nunota: 3361084 });
    expect(erp.simularNota).not.toHaveBeenCalled();
  });
});

describe('configuração do frete', () => {
  it('valor ausente ou inválido volta ao padrão', () => {
    expect(lerConfigFrete(null)).toEqual(CONFIG_FRETE_PADRAO);
    expect(lerConfigFrete('{x')).toEqual(CONFIG_FRETE_PADRAO);
    expect(lerConfigFrete('{"sankhya":false,"proprio":"sempre","simulacaoErp":true,"rotaSemFormula":"valor"}')).toEqual({
      ...CONFIG_FRETE_PADRAO,
      sankhya: false,
      proprio: 'sempre',
      simulacaoErp: true,
      rotaSemFormula: 'valor',
    });
  });

  it('não deixa desligar as duas fontes e guarda em settings', async () => {
    const prisma = { settings: { findUnique: jest.fn(async () => null), upsert: jest.fn(async () => undefined) } };
    const svc = new FreteConfigService(prisma as any);
    await expect(svc.salvar({ ...CONFIG_FRETE_PADRAO, sankhya: false, proprio: 'desligado' })).rejects.toThrow(
      'Ligue ao menos uma forma de frete',
    );
    await svc.salvar({ ...CONFIG_FRETE_PADRAO, simulacaoErp: true });
    expect(prisma.settings.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { chave: 'frete_config' } }),
    );
  });

  it('painel de frete exige a permissão de configurações', () => {
    expect(Reflect.getMetadata(PERMISSOES_KEY, FreteAdminController)).toEqual([PERMISSOES.ADMIN_CONFIG_GERENCIAR]);
  });
});

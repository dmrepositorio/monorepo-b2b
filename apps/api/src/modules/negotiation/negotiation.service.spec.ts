import { BadRequestException } from '@nestjs/common';
import { negociacaoAutorizada } from './grupo-autorizacao';
import { NegotiationService } from './negotiation.service';

const tpv = (o: Record<string, unknown>) => ({
  taxajuro: 0,
  tiptaxa: 'E',
  tipjuro: 'O',
  grupoautor: null,
  descmax: null,
  vendamax: null,
  ...o,
});

const ERP = [
  tpv({ codtipvenda: 11, descricao: 'À VISTA - 2%', taxajuro: 2 }),
  tpv({ codtipvenda: 343, descricao: 'VENDA - 28/42', taxajuro: 3, tiptaxa: 'U', tipjuro: 'I', grupoautor: 'V' }),
  tpv({ codtipvenda: 563, descricao: 'VENDA - 10/20', grupoautor: 'U', descmax: 7.5, vendamax: 5000 }),
  tpv({ codtipvenda: 77, descricao: 'BOM DIA 30', tiptaxa: 'U' }),
];

function montar(grupos: Record<number, string | null> = {}) {
  const erp = { negociacoesVigentes: jest.fn(async () => ERP) };
  const lr = {
    primeiro: jest.fn(async (c: any) => {
      const codparc = Number(c.parametros[0].valor);
      return codparc in grupos ? { CODPARC: String(codparc), GRUPOAUTOR: grupos[codparc] } : null;
    }),
  };
  const svc = new NegotiationService(erp as any, lr as any);
  return { svc, erp, lr };
}

describe('negociacaoAutorizada (regra CORE_E01861 do ERP)', () => {
  it.each<[string | null, string | null, boolean, string]>([
    ['VC', null, true, 'negociação sem grupo vale para todos'],
    [null, null, true, 'parceiro e negociação sem grupo'],
    ['VC', '  ', true, 'grupo só com espaços conta como vazio'],
    ['VC', 'V', true, 'letra contida (121 + TPV 42 no sandbox)'],
    ['VC', 'C', true, 'letra contida (121 + TPV 67)'],
    ['VC', 'U', false, 'letra ausente (121 + TPV 563)'],
    ['VC', 'T', false, 'letra ausente (121 + TPV 339)'],
    ['UV', 'U', true, '24271 + TPV 563'],
    ['VCT3', 'T', true, '30000 + TPV 339'],
    ['vc', 'V', false, 'maiúsculas e minúsculas contam (25037 + TPV 42)'],
    [null, 'V', false, 'parceiro sem grupo não usa negociação com grupo'],
    ['', 'V', false, 'parceiro com grupo vazio'],
    ['V,C', 'C', true, 'formato da ajuda, com vírgula'],
    ['AB,CD', 'CD', true, 'grupo de várias letras contido no texto (indexOf do ERP)'],
    ['ACBD', 'CD', false, 'grupo de várias letras não contíguo'],
  ])('parceiro %j, negociação %j → %s (%s)', (parceiro, negociacao, esperado) => {
    expect(negociacaoAutorizada(parceiro, negociacao)).toBe(esperado);
  });
});

describe('NegotiationService.list', () => {
  it('sem cliente: todas as negociações do ERP sem "Bom dia", com desconto e teto padrão', async () => {
    const { svc, lr } = montar();
    expect(await svc.list(9)).toEqual([
      {
        codtipvenda: 11,
        descricao: 'À VISTA - 2%',
        do_vendedor: false,
        pix: false,
        juro_no_preco: 0,
        desconto_maximo: 2,
        valor_maximo: null,
      },
      {
        codtipvenda: 343,
        descricao: 'VENDA - 28/42',
        do_vendedor: false,
        pix: false,
        juro_no_preco: 3,
        desconto_maximo: 3,
        valor_maximo: null,
      },
      {
        codtipvenda: 563,
        descricao: 'VENDA - 10/20',
        do_vendedor: false,
        pix: false,
        juro_no_preco: 0,
        // DESCMAX e VENDAMAX da TGFTPV.
        desconto_maximo: 7.5,
        valor_maximo: 5000,
      },
    ]);
    expect(lr.primeiro).not.toHaveBeenCalled();
  });

  it('com cliente: só as do grupo de autorização dele e as sem grupo', async () => {
    const { svc, lr } = montar({ 121: 'VC', 24271: 'UV', 35379: null });
    expect((await svc.list(9, 121)).map((n) => n.codtipvenda)).toEqual([11, 343]);
    expect((await svc.list(9, 24271)).map((n) => n.codtipvenda)).toEqual([11, 343, 563]);
    expect((await svc.list(9, 35379)).map((n) => n.codtipvenda)).toEqual([11]);
    expect(lr.primeiro).toHaveBeenCalledWith(
      expect.objectContaining({
        entidade: 'Parceiro',
        campos: 'CODPARC,GRUPOAUTOR',
        parametros: [{ valor: 121, tipo: 'I' }],
      }),
    );
  });

  it('findAtivasPorCodigo mantém o "Bom dia" e traz o grupo', async () => {
    const { svc } = montar();
    const mapa = await svc.findAtivasPorCodigo();
    expect(mapa.has(77)).toBe(true);
    expect(mapa.get(343)).toMatchObject({ grupoautor: 'V', taxajuro: 3 });
  });
});

describe('NegotiationService.exigirAutorizada', () => {
  it('recusa com 400 a negociação de grupo que o cliente não tem', async () => {
    const { svc } = montar({ 121: 'VC' });
    await expect(svc.exigirAutorizada(121, 563)).rejects.toThrow(BadRequestException);
    await expect(svc.exigirAutorizada(121, 563)).rejects.toThrow(
      'Negociação 563 não autorizada para este cliente (grupo de autorização).',
    );
  });

  it('aceita a do grupo do cliente e a sem grupo, sem ler o parceiro à toa', async () => {
    const { svc, lr } = montar({ 121: 'VC' });
    await expect(svc.exigirAutorizada(121, 343)).resolves.toBeUndefined();
    expect(lr.primeiro).toHaveBeenCalledTimes(1);
    await expect(svc.exigirAutorizada(121, 11)).resolves.toBeUndefined();
    expect(lr.primeiro).toHaveBeenCalledTimes(1);
  });

  it('negociação fora das ativas fica para o ERP decidir', async () => {
    const { svc, lr } = montar({ 121: 'VC' });
    await expect(svc.exigirAutorizada(121, 999)).resolves.toBeUndefined();
    expect(lr.primeiro).not.toHaveBeenCalled();
  });

  it('parceiro sem grupo (ou não encontrado) não usa negociação com grupo', async () => {
    const { svc } = montar({ 35379: null });
    await expect(svc.exigirAutorizada(35379, 343)).rejects.toThrow(BadRequestException);
    await expect(svc.exigirAutorizada(404, 343)).rejects.toThrow(BadRequestException);
  });
});

import { DatasetSaveError, DatasetSaveService } from './dataset-save.service';
import { GatewayError } from './gateway.client';

const CAMINHO = '/gateway/v1/mge/service.sbr?serviceName=DatasetSP.save&outputType=json';

function montar(resposta: any) {
  const gateway = {
    configurado: true,
    post: jest.fn(async () => (typeof resposta === 'function' ? resposta() : resposta)),
  };
  return { ds: new DatasetSaveService(gateway as any), gateway };
}

describe('DatasetSaveService.alterar', () => {
  it('monta o corpo com a chave em pk e os valores numerados depois dela', async () => {
    const { ds, gateway } = montar({
      status: '1',
      responseBody: { total: '1', result: [['172', '9', 'REF']] },
    });
    const r = await ds.alterar('Parceiro', { CODPARC: 172 }, { CODVEND: 9, OBSERVACOES: 'REF' });
    expect(gateway.post).toHaveBeenCalledWith(CAMINHO, {
      serviceName: 'DatasetSP.save',
      requestBody: {
        entityName: 'Parceiro',
        standAlone: false,
        fields: ['CODPARC', 'CODVEND', 'OBSERVACOES'],
        records: [{ pk: { CODPARC: '172' }, values: { '1': '9', '2': 'REF' } }],
      },
    });
    expect(r).toEqual({ CODPARC: '172', CODVEND: '9', OBSERVACOES: 'REF' });
  });

  it('chave composta: valores começam depois de todas as chaves', async () => {
    const { ds, gateway } = montar({ status: '1', responseBody: { result: [['1', '2', 'X']] } });
    await ds.alterar('Contato', { CODPARC: 1, CODCONTATO: 2 }, { NOMECONTATO: 'X' });
    const body = (gateway.post.mock.calls[0] as any[])[1].requestBody;
    expect(body.fields).toEqual(['CODPARC', 'CODCONTATO', 'NOMECONTATO']);
    expect(body.records[0]).toEqual({ pk: { CODPARC: '1', CODCONTATO: '2' }, values: { '2': 'X' } });
  });

  it('campo da chave repetido em campos não vai duas vezes', async () => {
    const { ds, gateway } = montar({ status: '1', responseBody: { result: [['1', 'N']] } });
    await ds.alterar('Parceiro', { CODPARC: 1 }, { CODPARC: 1, ATIVO: 'N' });
    expect((gateway.post.mock.calls[0] as any[])[1].requestBody.fields).toEqual(['CODPARC', 'ATIVO']);
  });

  it('status diferente de 1: DatasetSaveError com a mensagem do ERP', async () => {
    const { ds } = montar({ status: '0', statusMessage: 'Campo inválido' });
    const e = await ds.alterar('Parceiro', { CODPARC: 1 }, { ATIVO: 'X' }).catch((x) => x);
    expect(e).toBeInstanceOf(DatasetSaveError);
    expect(e.message).toBe('Campo inválido');
  });

  it('erro HTTP passa adiante como GatewayError', async () => {
    const { ds } = montar(() => {
      throw new GatewayError(502, null, null, 'x');
    });
    await expect(ds.alterar('Parceiro', { CODPARC: 1 }, { ATIVO: 'N' })).rejects.toBeInstanceOf(GatewayError);
  });

  it('sem campos ou sem chave nem chama o ERP', async () => {
    const { ds, gateway } = montar({ status: '1' });
    await expect(ds.alterar('Parceiro', { CODPARC: 1 }, {})).rejects.toThrow('nenhum campo');
    await expect(ds.alterar('Parceiro', {}, { ATIVO: 'N' })).rejects.toThrow('chave');
    expect(gateway.post).not.toHaveBeenCalled();
  });
});

describe('DatasetSaveService.incluir', () => {
  it('sem pk, valores numerados a partir de 0', async () => {
    const { ds, gateway } = montar({ status: '1', responseBody: { result: [['35612', 'ENTREGA']] } });
    const r = await ds.incluir('Contato', { CODPARC: 35612, NOMECONTATO: 'ENTREGA' });
    expect((gateway.post.mock.calls[0] as any[])[1].requestBody).toEqual({
      entityName: 'Contato',
      standAlone: false,
      fields: ['CODPARC', 'NOMECONTATO'],
      records: [{ values: { '0': '35612', '1': 'ENTREGA' } }],
    });
    expect(r).toEqual({ CODPARC: '35612', NOMECONTATO: 'ENTREGA' });
  });

  it('recusa do ERP: DatasetSaveError', async () => {
    const { ds } = montar({ status: '0', statusMessage: 'CEP inválido' });
    await expect(ds.incluir('Contato', { CODPARC: 1 })).rejects.toBeInstanceOf(DatasetSaveError);
  });
});

describe('DatasetSaveService.gravarVarios', () => {
  it('altera e inclui na mesma chamada, cada um só com os campos que traz', async () => {
    const { ds, gateway } = montar({ status: '1', responseBody: {} });
    await ds.gravarVarios('MetaAtual', ['CODMETA', 'CODVEND', 'MARCA'], [
      { chave: { CODMETA: 1, CODVEND: 9, MARCA: ' ' }, campos: { PERCENTUAL: 25 } },
      { chave: { CODMETA: 1, CODVEND: 12 }, campos: { PREVREC: 10, PERCENTUAL: 75 }, incluir: true },
    ]);
    const body = (gateway.post.mock.calls[0] as any[])[1].requestBody;
    expect(body.fields).toEqual(['CODMETA', 'CODVEND', 'MARCA', 'PERCENTUAL', 'PREVREC']);
    expect(body.records).toEqual([
      { pk: { CODMETA: '1', CODVEND: '9', MARCA: ' ' }, values: { '3': '25' } },
      { values: { '0': '1', '1': '12', '3': '75', '4': '10' } },
    ]);
  });

  it('chave incompleta não sai daqui; lista vazia não chama o ERP; recusa vira erro', async () => {
    const { ds, gateway } = montar({ status: '0', statusMessage: 'não' });
    await expect(
      ds.gravarVarios('MetaAtual', ['A', 'B'], [{ chave: { A: 1 }, campos: { X: 1 } }]),
    ).rejects.toThrow('chave sem B');
    await ds.gravarVarios('MetaAtual', ['A'], []);
    expect(gateway.post).not.toHaveBeenCalled();
    await expect(
      ds.gravarVarios('MetaAtual', ['A'], [{ chave: { A: 1 }, campos: { X: 1 } }]),
    ).rejects.toBeInstanceOf(DatasetSaveError);
  });
});

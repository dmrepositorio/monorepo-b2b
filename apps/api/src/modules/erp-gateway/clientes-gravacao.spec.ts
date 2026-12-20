import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ClientesGravacaoService, nomesDeRua, separarTelefone } from './clientes-gravacao.service';
import { DatasetSaveService } from './dataset-save.service';
import { GatewayError } from './gateway.client';

const DO_ERP = {
  CEP: '74989840',
  CODEND: '432935',
  CODBAI: '21355',
  CODCID: '22',
  Endereco_NOMEEND: 'BR 153',
  Bairro_NOMEBAI: 'SETOR ROSAS DOS VENTOS',
  Cidade_NOMECID: 'Aparecida de Goiania',
  Cidade_CODMUNFIS: '5201405',
  Cidade_UnidadeFederativa_UF: 'GO',
};

const DATASET = '/gateway/v1/mge/service.sbr?serviceName=DatasetSP.save&outputType=json';
const SAVE_OK = { status: '1', responseBody: { total: '1' } };

function montar(
  opts: { cepNoErp?: boolean; viaCep?: any; post?: any; save?: any; busca?: Record<string, string | null> } = {},
) {
  const gateway = {
    post: jest.fn(async (caminho: string, body: any) => {
      if (caminho === DATASET) return opts.save ? opts.save(body) : SAVE_OK;
      return opts.post ? opts.post(body) : { codigoCliente: 50001 };
    }),
  };
  const lr = {
    primeiro: jest.fn(async (c: any) => {
      if (c.entidade === 'Parceiro') return opts.cepNoErp === false ? null : DO_ERP;
      const v = opts.busca?.[c.entidade + ':' + c.parametros[0].valor];
      return v ? { [c.campos]: v } : null;
    }),
  };
  const svc = new ClientesGravacaoService(gateway as any, lr as any, new DatasetSaveService(gateway as any));
  svc.fetch = jest.fn(async () => ({
    ok: true,
    status: 200,
    json: async () =>
      opts.viaCep ?? {
        logradouro: 'Rua 1',
        bairro: 'Centro',
        localidade: 'Goiânia',
        uf: 'GO',
        ibge: '5208707',
      },
  })) as any;
  const saves = () =>
    gateway.post.mock.calls.filter((c: any[]) => c[0] === DATASET).map((c: any[]) => c[1].requestBody);
  return { svc, gateway, lr, saves };
}

describe('nomesDeRua', () => {
  it('tenta o nome inteiro e sem o tipo', () => {
    expect(nomesDeRua('Rua 1')).toEqual(['RUA 1', '1']);
    expect(nomesDeRua('Avenida T-63')).toEqual(['AVENIDA T-63', 'T-63']);
    expect(nomesDeRua('BR 153')).toEqual(['BR 153']);
  });
});

describe('separarTelefone', () => {
  it('DDD nos dois primeiros dígitos quando há 10 ou 11', () => {
    expect(separarTelefone('62999998888')).toEqual({ telefoneDdd: '62', telefoneNumero: '999998888' });
    expect(separarTelefone('06232221111')).toEqual({ telefoneDdd: '62', telefoneNumero: '32221111' });
    expect(separarTelefone('32221111')).toEqual({ telefoneNumero: '32221111' });
    expect(separarTelefone('')).toEqual({});
  });
});

describe('ClientesGravacaoService.endereco', () => {
  it('CEP com cliente no ERP: chaves, nomes e IBGE de lá, sem ViaCEP', async () => {
    const { svc } = montar();
    const e = await svc.endereco('74989-840');
    expect(e).toEqual({
      cep: '74989840',
      codend: 432935,
      codbai: 21355,
      codcid: 22,
      logradouro: 'BR 153',
      bairro: 'SETOR ROSAS DOS VENTOS',
      cidade: 'Aparecida de Goiania',
      uf: 'GO',
      codigo_ibge: '5201405',
    });
    expect(svc.fetch).not.toHaveBeenCalled();
  });

  it('CEP novo: ViaCEP, sem chaves', async () => {
    const { svc } = montar({ cepNoErp: false });
    const e = await svc.endereco('74000000');
    expect(e).toMatchObject({ codend: null, cidade: 'Goiânia', codigo_ibge: '5208707' });
  });

  it('CEP inexistente no ViaCEP: 404', async () => {
    const { svc } = montar({ cepNoErp: false, viaCep: { erro: true } });
    await expect(svc.endereco('74000000')).rejects.toThrow(NotFoundException);
  });

  it('CEP com tamanho errado nem consulta', async () => {
    const { svc, lr } = montar();
    await expect(svc.endereco('123')).rejects.toThrow(BadRequestException);
    expect(lr.primeiro).not.toHaveBeenCalled();
  });

  it.each(['00000000', '00000-000', '00.000-000'])(
    'CEP só de zeros (%s): 400 sem consultar o ERP nem o ViaCEP',
    async (cep) => {
      const { svc, lr } = montar();
      await expect(svc.endereco(cep)).rejects.toThrow(BadRequestException);
      expect(lr.primeiro).not.toHaveBeenCalled();
      expect(svc.fetch).not.toHaveBeenCalled();
    },
  );

  it.each(['7498984a0', '74989-840x', '', '   ', '749898400'])(
    'CEP inválido (%p): 400 sem consultar',
    async (cep) => {
      const { svc, lr } = montar();
      await expect(svc.endereco(cep)).rejects.toThrow(BadRequestException);
      expect(lr.primeiro).not.toHaveBeenCalled();
      expect(svc.fetch).not.toHaveBeenCalled();
    },
  );
});

describe('ClientesGravacaoService.incluir', () => {
  it('POST da documentação; vendedor e observações depois, pelo DatasetSP.save', async () => {
    const { svc, gateway, saves } = montar();
    const cod = await svc.incluir({
      nome: 'OFICINA TESTE',
      razao: 'OFICINA TESTE LTDA',
      documento: '07647358000230',
      tipo: 'J',
      inscricao: 'ISENTO',
      classificms: 'C',
      email: 'a@b.com',
      telefone: '62999998888',
      cep: '74989840',
      numero: '',
      observacoes: 'Ponto de referência: posto',
      codvend: 9,
    });
    expect(cod).toBe(50001);
    const [caminho, body] = gateway.post.mock.calls[0] as any[];
    expect(caminho).toBe('/v1/parceiros/clientes');
    expect(body).toEqual({
      tipo: 'PJ',
      cnpjCpf: '07647358000230',
      nome: 'OFICINA TESTE',
      razao: 'OFICINA TESTE LTDA',
      ieRg: 'ISENTO',
      email: 'a@b.com',
      telefoneDdd: '62',
      telefoneNumero: '999998888',
      endereco: {
        logradouro: 'BR 153',
        numero: 'S/N',
        bairro: 'SETOR ROSAS DOS VENTOS',
        cidade: 'Aparecida de Goiania',
        codigoIbge: '5201405',
        uf: 'GO',
        cep: '74989840',
      },
      CLASSIFICMS: 'C',
    });
    expect(saves()).toEqual([
      {
        entityName: 'Parceiro',
        standAlone: false,
        fields: ['CODPARC', 'CODVEND', 'CLASSIFICMS', 'OBSERVACOES'],
        records: [
          {
            pk: { CODPARC: '50001' },
            values: { '1': '9', '2': 'C', '3': 'Ponto de referência: posto' },
          },
        ],
      },
    ]);
  });

  it('sem vendedor nem observações: só o POST', async () => {
    const { svc, saves } = montar();
    await svc.incluir({ nome: 'X', documento: '1', tipo: 'F', cep: '74989840' });
    expect(saves()).toEqual([]);
  });

  it('save recusado depois do POST: 503 com o código criado', async () => {
    const { svc } = montar({ save: () => ({ status: '0', statusMessage: 'Vendedor inválido' }) });
    await expect(
      svc.incluir({ nome: 'X', documento: '1', tipo: 'F', cep: '74989840', codvend: 9 }),
    ).rejects.toThrow('código 50001');
  });

  it('409 do ERP vira 400 com a mensagem dele', async () => {
    const { svc } = montar({
      post: async () => {
        throw new GatewayError(409, 'CONFLICT', 'Parceiro já cadastrado', 'x');
      },
    });
    await expect(
      svc.incluir({ nome: 'X', documento: '1', tipo: 'F', cep: '74989840' }),
    ).rejects.toThrow('Parceiro já cadastrado');
  });

  it('erro 5xx do ERP vira 503', async () => {
    const { svc } = montar({
      post: async () => {
        throw new GatewayError(502, null, null, 'x');
      },
    });
    await expect(
      svc.incluir({ nome: 'X', documento: '1', tipo: 'F', cep: '74989840' }),
    ).rejects.toThrow('O ERP não respondeu');
  });
});

describe('ClientesGravacaoService.alterar', () => {
  it('só os campos enviados, pelo DatasetSP.save', async () => {
    const { svc, saves, lr } = montar();
    await svc.alterar(172, { nome: 'NOVO', email: null, telefone: '(62) 99999-8888', codvend: 9 });
    expect(saves()[0]).toMatchObject({
      fields: ['CODPARC', 'NOMEPARC', 'EMAIL', 'TELEFONE', 'CODVEND'],
      records: [{ pk: { CODPARC: '172' }, values: { '1': 'NOVO', '2': '', '3': '62999998888', '4': '9' } }],
    });
    expect(lr.primeiro).not.toHaveBeenCalled();
  });

  it('número e complemento sozinhos, sem mexer no CEP', async () => {
    const { svc, saves } = montar();
    await svc.alterar(172, { numero: ' ', complemento: null });
    expect(saves()[0].fields).toEqual(['CODPARC', 'NUMEND', 'COMPLEMENTO']);
    expect(saves()[0].records[0].values).toEqual({ '1': 'S/N', '2': '' });
  });

  it('CEP com cliente no ERP: chaves de lá', async () => {
    const { svc, saves } = montar();
    await svc.alterar(172, { cep: '74989840' });
    expect(saves()[0].fields).toEqual(['CODPARC', 'CEP', 'CODCID', 'CODBAI', 'CODEND']);
    expect(saves()[0].records[0].values).toEqual({ '1': '74989840', '2': '22', '3': '21355', '4': '432935' });
  });

  it('CEP do ViaCEP: cidade pelo IBGE, bairro e rua pelo nome (sem o tipo)', async () => {
    const { svc, saves } = montar({
      cepNoErp: false,
      busca: { 'Cidade:5208707': '1', 'Bairro:CENTRO': '7', 'Endereco:1': '88' },
    });
    await svc.alterar(172, { cep: '74000000' });
    expect(saves()[0].records[0].values).toEqual({ '1': '74000000', '2': '1', '3': '7', '4': '88' });
  });

  it('rua sem cadastro no ERP: 400 dizendo o que falta, sem gravar', async () => {
    const { svc, saves } = montar({ cepNoErp: false, busca: { 'Cidade:5208707': '1', 'Bairro:CENTRO': '7' } });
    await expect(svc.alterar(172, { cep: '74000000' })).rejects.toThrow('rua Rua 1');
    expect(saves()).toEqual([]);
  });

  it('coordenadas', async () => {
    const { svc, saves } = montar();
    await svc.alterar(172, { latitude: -16.7, longitude: -49.2 });
    expect(saves()[0].records[0].values).toEqual({ '1': '-16.7', '2': '-49.2' });
  });

  it('coordenadas junto com o endereço vão numa segunda gravação', async () => {
    const { svc, saves } = montar();
    await svc.alterar(172, { cep: '74989840', latitude: -16.7, longitude: -49.2 });
    expect(saves().map((r) => r.fields)).toEqual([
      ['CODPARC', 'CEP', 'CODCID', 'CODBAI', 'CODEND'],
      ['CODPARC', 'LATITUDE', 'LONGITUDE'],
    ]);
  });

  it('save recusado: 400 com a mensagem do ERP', async () => {
    const { svc } = montar({ save: () => ({ status: '0', statusMessage: 'Campo inválido' }) });
    await expect(svc.alterar(172, { nome: 'X' })).rejects.toThrow('Campo inválido');
  });

  it('nada para alterar: 400', async () => {
    const { svc, gateway } = montar();
    await expect(svc.alterar(172, {})).rejects.toThrow('Nenhum campo');
    expect(gateway.post).not.toHaveBeenCalled();
  });
});

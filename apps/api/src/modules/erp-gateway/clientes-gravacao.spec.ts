import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ClientesGravacaoService, separarTelefone } from './clientes-gravacao.service';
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

function montar(opts: { cepNoErp?: boolean; viaCep?: any; post?: any; put?: any; atual?: any } = {}) {
  const gateway = {
    post: jest.fn(opts.post ?? (async () => ({ codigoCliente: 50001 }))),
    put: jest.fn(opts.put ?? (async () => ({ codigoCliente: 172 }))),
  };
  const lr = { primeiro: jest.fn(async () => (opts.cepNoErp === false ? null : DO_ERP)) };
  const clientes = {
    porCodigo: jest.fn(async () =>
      opts.atual === undefined
        ? { codparc: 172, cep: '74989840', numend: '10', complemento: 'SALA 2' }
        : opts.atual,
    ),
  };
  const svc = new ClientesGravacaoService(gateway as any, lr as any, clientes as any);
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
  return { svc, gateway, lr, clientes };
}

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
});

describe('ClientesGravacaoService.incluir', () => {
  it('monta o POST da documentação e os campos nativos', async () => {
    const { svc, gateway } = montar();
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
      CODVEND: 9,
      CLASSIFICMS: 'C',
      OBSERVACOES: 'Ponto de referência: posto',
    });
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
  it('só os campos enviados; sem endereço não lê o cliente', async () => {
    const { svc, gateway, clientes } = montar();
    await svc.alterar(172, { nome: 'NOVO', email: null });
    expect(gateway.put).toHaveBeenCalledWith('/v1/parceiros/clientes/172', { nome: 'NOVO', email: '' });
    expect(clientes.porCodigo).not.toHaveBeenCalled();
  });

  it('mudar o número manda o endereço inteiro, com o complemento atual', async () => {
    const { svc, gateway } = montar();
    await svc.alterar(172, { numero: '200' });
    const body = (gateway.put.mock.calls[0] as any[])[1];
    expect(body.endereco).toMatchObject({ numero: '200', complemento: 'SALA 2', cep: '74989840', codigoIbge: '5201405' });
  });

  it('coordenadas vão no endereço', async () => {
    const { svc, gateway } = montar();
    await svc.alterar(172, { latitude: -16.7, longitude: -49.2 });
    const body = (gateway.put.mock.calls[0] as any[])[1];
    expect(body.endereco).toMatchObject({ latitude: '-16.7', longitude: '-49.2', numero: '10' });
  });

  it('nada para alterar: 400', async () => {
    const { svc, gateway } = montar();
    await expect(svc.alterar(172, {})).rejects.toThrow('Nenhum campo');
    expect(gateway.put).not.toHaveBeenCalled();
  });
});

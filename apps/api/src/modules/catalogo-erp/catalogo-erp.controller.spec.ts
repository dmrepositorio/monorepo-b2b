import { BadRequestException } from '@nestjs/common';
import {
  CatalogoErpController,
  montarEscopo,
  SincronizarEspelhoDto,
} from './catalogo-erp.controller';

const dto = (v: Partial<SincronizarEspelhoDto>): SincronizarEspelhoDto =>
  Object.assign(new SincronizarEspelhoDto(), v);

describe('montarEscopo', () => {
  it('um escopo por vez vira o objeto certo', () => {
    expect(montarEscopo(dto({ codprod: 10 }))).toEqual({ codprod: 10 });
    expect(montarEscopo(dto({ codgrupoprod: 990100 }))).toEqual({ codgrupoprod: 990100 });
    expect(montarEscopo(dto({ marca: ' Acme ' }))).toEqual({ marca: 'Acme' });
  });

  it('sem escopo, ou marca vazia, é indefinido', () => {
    expect(montarEscopo(dto({}))).toBeUndefined();
    expect(montarEscopo(dto({ completa: true }))).toBeUndefined();
    expect(montarEscopo(dto({ marca: '   ' }))).toBeUndefined();
  });

  it('mais de um escopo é recusado', () => {
    expect(() => montarEscopo(dto({ codprod: 10, codgrupoprod: 5 }))).toThrow(BadRequestException);
    expect(() => montarEscopo(dto({ codprod: 10, marca: 'x' }))).toThrow(BadRequestException);
  });

  it('escopo junto de carga completa ou de saldo é recusado', () => {
    expect(() => montarEscopo(dto({ codprod: 10, completa: true }))).toThrow(BadRequestException);
    expect(() => montarEscopo(dto({ codgrupoprod: 5, estoque: true }))).toThrow(
      BadRequestException,
    );
  });
});

describe('CatalogoErpController.sincronizar', () => {
  it('passa o escopo adiante para o espelho', async () => {
    const espelho = { iniciar: jest.fn(async () => ({})) };
    const ctrl = new CatalogoErpController(espelho as never, {} as never, {} as never);

    await ctrl.sincronizar(dto({ codgrupoprod: 990100 }));

    expect(espelho.iniciar).toHaveBeenCalledWith({
      completa: false,
      estoque: false,
      escopo: { codgrupoprod: 990100 },
    });
  });

  it('sem escopo, dispara a carga comum', async () => {
    const espelho = { iniciar: jest.fn(async () => ({})) };
    const ctrl = new CatalogoErpController(espelho as never, {} as never, {} as never);

    await ctrl.sincronizar(dto({ completa: true }));

    expect(espelho.iniciar).toHaveBeenCalledWith({
      completa: true,
      estoque: false,
      escopo: undefined,
    });
  });
});

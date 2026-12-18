import 'reflect-metadata';
import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaModule } from '../../prisma/prisma.module';
import { PrismaService } from '../../prisma/prisma.service';
import { ArmazenamentoModule } from '../armazenamento/armazenamento.module';
import { ErpPainelService } from '../erp/erp-painel.service';
import { SessionModule } from '../../common/auth/session.module';
import { AcessoService } from '../../common/auth/acesso.service';
import { ErpGatewayModule } from './erp-gateway.module';
import { CustomerModule } from '../customer/customer.module';
import { CustomerService } from '../customer/customer.service';
import { CustomerController } from '../customer/customer.controller';
import { AuthModule } from '../auth/auth.module';
import { AuthService } from '../auth/auth.service';
import { UserModule } from '../user/user.module';
import { UserService } from '../user/user.service';
import { CheckinModule } from '../checkin/checkin.module';
import { CheckinService } from '../checkin/checkin.service';
import { GeocodeService } from '../checkin/geocode.service';
import { CheckoutModule } from '../checkout/checkout.module';
import { CheckoutService } from '../checkout/checkout.service';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

/** A tela de configurações (SettingsModule, usado pelo check-in) pede o painel da empresa padrão. */
@Global()
@Module({
  providers: [{ provide: ErpPainelService, useValue: {} }],
  exports: [ErpPainelService],
})
class PainelErpFalso {}

/**
 * Clientes, posse, login, cadastro de conta, check-in e check-out falam com
 * o ERP só pela API Gateway. O módulo antigo (JSESSIONID e SQL cru) foi
 * apagado; aqui fica a garantia de que ele não volta.
 */
describe('Clientes, posse, login, check-in e check-out sem o caminho antigo', () => {
  const migrados = [
    AcessoService,
    CustomerService,
    CustomerController,
    AuthService,
    UserService,
    CheckinService,
    GeocodeService,
    CheckoutService,
  ];

  it('o módulo sankhya (JSESSIONID) não existe mais', () => {
    expect(existsSync(join(__dirname, '..', 'sankhya'))).toBe(false);
  });

  it.each(migrados.map((c) => [c.name, c] as const))(
    '%s não injeta nada do caminho antigo',
    (_nome, classe) => {
      const deps: unknown[] = Reflect.getMetadata('design:paramtypes', classe) ?? [];
      expect(deps.length).toBeGreaterThan(0);
      const nomes = deps.map((d) => (d as { name?: string })?.name ?? '');
      expect(nomes.filter((n) => /^Sankhya/.test(n))).toEqual([]);
    },
  );

  it('os módulos montam só com a API Gateway', async () => {
    const modulo = await Test.createTestingModule({
      imports: [
        PrismaModule,
        ArmazenamentoModule,
        PainelErpFalso,
        ErpGatewayModule,
        SessionModule,
        CustomerModule,
        AuthModule,
        UserModule,
        CheckinModule,
        CheckoutModule,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();

    for (const classe of [AcessoService, CustomerService, AuthService, UserService, CheckoutService]) {
      expect(modulo.get(classe, { strict: false })).toBeInstanceOf(classe);
    }
    await modulo.close();
  });
});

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
import { SankhyaService } from '../sankhya/sankhya.service';
import { SankhyaRepository } from '../sankhya/sankhya.repository';

/** A tela de configurações (SettingsModule, usado pelo check-in) pede o painel do ERP antigo. */
@Global()
@Module({
  providers: [{ provide: ErpPainelService, useValue: {} }],
  exports: [ErpPainelService],
})
class PainelErpFalso {}

/**
 * Clientes, posse, login, cadastro de conta, check-in e check-out falam com
 * o ERP só pela API Gateway: nenhum deles recebe o SankhyaService
 * (JSESSIONID) nem o SankhyaRepository (SQL cru).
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

  it.each(migrados.map((c) => [c.name, c] as const))(
    '%s não injeta SankhyaService nem SankhyaRepository',
    (_nome, classe) => {
      const deps: unknown[] = Reflect.getMetadata('design:paramtypes', classe) ?? [];
      expect(deps.length).toBeGreaterThan(0);
      expect(deps).not.toContain(SankhyaService);
      expect(deps).not.toContain(SankhyaRepository);
    },
  );

  it('os módulos montam sem importar o SankhyaModule', async () => {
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

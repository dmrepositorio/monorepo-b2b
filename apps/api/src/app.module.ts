import { Module, MiddlewareConsumer, NestModule } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { ClientIpThrottlerGuard } from './common/throttle/client-ip-throttler.guard';
import { ApiKeyGuard } from './common/guards/api-key.guard';
import { SessionGuard } from './common/auth/session.guard';
import { AuditInterceptor, AuditMiddleware } from './common/interceptors/audit.interceptor';
import { SessionModule } from './common/auth/session.module';
import { HealthModule } from './modules/health/health.module';
import { DemoModule } from './modules/demo/demo.module';
import { PrismaModule } from './prisma/prisma.module';
import { ArmazenamentoModule } from './modules/armazenamento/armazenamento.module';
import { ErpModule } from './modules/erp/erp.module';
import { ErpGatewayModule } from './modules/erp-gateway/erp-gateway.module';
import { SankhyaModule } from './modules/sankhya/sankhya.module';
import { MailModule } from './modules/mail/mail.module';
import { AuthModule } from './modules/auth/auth.module';
import { UserModule } from './modules/user/user.module';
import { CustomerModule } from './modules/customer/customer.module';
import { PriceTableModule } from './modules/price-table/price-table.module';
import { VisitModule } from './modules/visit/visit.module';
import { OrderModule } from './modules/order/order.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { ProductModule } from './modules/product/product.module';
import { ProductImageModule } from './modules/product-image/product-image.module';
import { ProductGroupModule } from './modules/product-group/product-group.module';
import { PublicCatalogModule } from './modules/public-catalog/public-catalog.module';
import { CompanyModule } from './modules/company/company.module';
import { BrandModule } from './modules/brand/brand.module';
import { FavoriteModule } from './modules/favorite/favorite.module';
import { BannerModule } from './modules/banner/banner.module';
import { SettingsModule } from './modules/settings/settings.module';
import { NewsletterModule } from './modules/newsletter/newsletter.module';
import { ExclusaoDadosModule } from './modules/exclusao-dados/exclusao-dados.module';
import { PaginasModule } from './modules/paginas/paginas.module';
import { SyncModule } from './modules/sync/sync.module';
import { CheckinModule } from './modules/checkin/checkin.module';
import { CheckoutModule } from './modules/checkout/checkout.module';
import { PlateModule } from './modules/plate/plate.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { NegotiationModule } from './modules/negotiation/negotiation.module';
import { CarrierModule } from './modules/carrier/carrier.module';
import { VisitRegistrationModule } from './modules/visit-registration/visit-registration.module';
import { AdminModule } from './modules/admin/admin.module';
import { OrcamentoAgenteModule } from './modules/orcamento-agente/orcamento-agente.module';
import { OrcamentoModule } from './modules/orcamento/orcamento.module';
import { MercadoPagoModule } from './modules/mercadopago/mercadopago.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    // Teto global folgado, como o `throttle:api` da antiga (12000/min).
    // As rotas sensíveis apertam isso com @Throttle.
    ThrottlerModule.forRoot([{ name: 'default', limit: 12_000, ttl: 60_000 }]),
    PrismaModule,
    ArmazenamentoModule,
    ErpModule,
    ErpGatewayModule,
    SessionModule,
    SankhyaModule,
    MailModule,
    HealthModule,
    DemoModule,
    AuthModule,
    UserModule,
    CustomerModule,
    PriceTableModule,
    VisitModule,
    VisitRegistrationModule,
    OrderModule,
    CatalogModule,
    ProductModule,
    ProductImageModule,
    ProductGroupModule,
    PublicCatalogModule,
    CompanyModule,
    BrandModule,
    FavoriteModule,
    BannerModule,
    SettingsModule,
    NewsletterModule,
    ExclusaoDadosModule,
    PaginasModule,
    SyncModule,
    CheckinModule,
    CheckoutModule,
    PlateModule,
    DashboardModule,
    NegotiationModule,
    CarrierModule,
    AdminModule,
    OrcamentoAgenteModule,
    OrcamentoModule,
    MercadoPagoModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ApiKeyGuard,
    },
    {
      provide: APP_GUARD,
      useClass: ClientIpThrottlerGuard,
    },
    // Depois da API key: primeiro "este cliente pode falar com a API", só
    // então "esta pessoa pode ver esta tela".
    {
      provide: APP_GUARD,
      useClass: SessionGuard,
    },
    // Operação de quem está logado e 403 vão para `audit_log` (AuditMiddleware);
    // o interceptor só anota o NUNOTA.
    {
      provide: APP_INTERCEPTOR,
      useClass: AuditInterceptor,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(AuditMiddleware).forRoutes('*');
  }
}

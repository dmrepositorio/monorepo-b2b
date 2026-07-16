import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ApiKeyGuard } from './common/guards/api-key.guard';
import { HealthModule } from './modules/health/health.module';
import { DemoModule } from './modules/demo/demo.module';

@Module({
  imports: [HealthModule, DemoModule],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ApiKeyGuard,
    },
  ],
})
export class AppModule {}


import { Module } from '@nestjs/common';
import { BuscaProdutosService } from './busca-produtos.service';
import { CatalogoConfigService } from './catalogo-config.service';
import { CatalogoErpController } from './catalogo-erp.controller';
import { CatalogoErpService } from './catalogo-erp.service';
import { EspelhoProdutosService } from './espelho-produtos.service';
import { GruposLiberadosService } from './grupos-liberados.service';
import { MedidasProdutosService } from './medidas-produtos.service';

/**
 * Catálogo pela API Gateway: leituras ao vivo no ERP (preço, saldo,
 * unidades, similares), o espelho de produtos e saldo no Postgres e as
 * configurações do catálogo. GatewayClient e LoadRecordsService vêm do
 * ErpGatewayModule (global).
 */
@Module({
  controllers: [CatalogoErpController],
  providers: [
    CatalogoErpService,
    CatalogoConfigService,
    BuscaProdutosService,
    EspelhoProdutosService,
    MedidasProdutosService,
    GruposLiberadosService,
  ],
  exports: [
    CatalogoErpService,
    CatalogoConfigService,
    BuscaProdutosService,
    EspelhoProdutosService,
    MedidasProdutosService,
    GruposLiberadosService,
  ],
})
export class CatalogoErpModule {}

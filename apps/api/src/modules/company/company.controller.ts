import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CompanyService } from './company.service';

/**
 * Sem `@RequirePermission`: a lista de filiais é pública.
 *
 * O catálogo aberto precisa dela para calcular disponibilidade antes de
 * qualquer login, e são os mesmos endereços que já estão no rodapé do site.
 * A `X-API-KEY` continua obrigatória — o guard dela é global.
 */
@ApiTags('companies')
@Controller('companies')
export class CompanyController {
  constructor(private readonly companyService: CompanyService) {}

  @Get()
  @ApiOperation({ summary: 'Filiais do grupo (TSIEMP), para escolher codemp.' })
  async list() {
    return this.companyService.list();
  }
}

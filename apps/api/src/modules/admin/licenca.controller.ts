import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsString } from 'class-validator';
import { SomenteAdmin } from '../../common/auth/session.decorator';
import { LicencaService } from '../../common/licenca/licenca.service';

export class SalvarLicencaDto {
  /** Recursos desligados; o que não estiver na lista fica liberado. */
  @IsArray({ message: 'Envie a lista de recursos desligados' })
  @ArrayMaxSize(100)
  @IsString({ each: true })
  desligados!: string[];
}

/**
 * Licenciamento da instância: só o admin (o fornecedor) vê e altera.
 *
 * Fica fora das permissões de propósito: nenhuma marcação de usuário dá esse
 * acesso, nem a quem gerencia usuários no cliente.
 */
@ApiTags('admin')
@ApiBearerAuth()
@SomenteAdmin()
@Controller('admin/licenca')
export class LicencaController {
  constructor(private readonly licenca: LicencaService) {}

  @Get()
  @ApiOperation({ summary: 'Recursos da instância e quais estão liberados.' })
  async ver() {
    return this.licenca.ver();
  }

  @Put()
  @ApiOperation({ summary: 'Grava os recursos desligados da instância.' })
  async salvar(@Body() body: SalvarLicencaDto) {
    return this.licenca.salvar(body.desligados);
  }
}

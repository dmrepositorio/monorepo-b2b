import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { ExclusaoDadosService } from './exclusao-dados.service';
import { RequirePermission } from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';

class SolicitarDto {
  @IsString({ message: 'Informe o CNPJ' })
  @MaxLength(20, { message: 'CNPJ inválido' })
  cnpj!: string;

  @IsEmail({}, { message: 'Informe um e-mail válido' })
  @MaxLength(180, { message: 'E-mail muito longo' })
  email!: string;

  @IsString({ message: 'Informe o responsável' })
  @MinLength(3, { message: 'Informe o nome do responsável' })
  @MaxLength(120, { message: 'Nome deve ter no máximo 120 caracteres' })
  responsavel!: string;
}

/**
 * Exclusão de dados (exigência da Google Play).
 *
 * `POST` é **público**: é o formulário de /excluir-dados na loja. Listar e
 * concluir exigem `admin.exclusao_dados.ver`.
 */
@ApiTags('exclusao-dados')
@Controller('exclusao-dados')
export class ExclusaoDadosController {
  constructor(private readonly service: ExclusaoDadosService) {}

  @Post()
  // Formulário público: segura robô enchendo a tabela.
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Registra um pedido de exclusão de dados.' })
  async solicitar(@Body() body: SolicitarDto) {
    return this.service.solicitar(body);
  }

  @Get()
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_EXCLUSAO_DADOS_VER)
  @ApiOperation({ summary: 'Pedidos de exclusão de dados.' })
  async listar() {
    return this.service.listar();
  }

  @Patch(':id/concluir')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_EXCLUSAO_DADOS_VER)
  @ApiOperation({ summary: 'Marca o pedido como atendido.' })
  async concluir(@Param('id', ParseIntPipe) id: number) {
    return this.service.concluir(id);
  }
}

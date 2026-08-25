import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { NewsletterService } from './newsletter.service';
import { RequirePermission } from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';

class InscreverDto {
  @IsEmail({}, { message: 'Informe um e-mail válido' })
  @MaxLength(180, { message: 'E-mail muito longo' })
  email!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120, { message: 'Nome deve ter no máximo 120 caracteres' })
  nome?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  origem?: string;
}

class ListarDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  busca?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  limit?: number;
}

/**
 * Newsletter da vitrine.
 *
 * `POST` é **público** — é o formulário do rodapé da home, preenchido por
 * visitante. A listagem exige `admin.mailing.ver`.
 */
@ApiTags('newsletter')
@Controller('newsletter')
export class NewsletterController {
  constructor(private readonly newsletterService: NewsletterService) {}

  @Post()
  // 200 e não 201: o cliente trata qualquer outro código como erro.
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Inscreve um e-mail no mailing.' })
  async inscrever(@Body() body: InscreverDto) {
    return this.newsletterService.inscrever(body);
  }

  @Get()
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_MAILING_VER)
  @ApiOperation({ summary: 'Quem está no mailing.' })
  async listar(@Query() query: ListarDto) {
    return this.newsletterService.listar(query);
  }
}

import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import {
  RequirePermission,
  Sessao,
  UsuarioLogado,
} from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { OpenRouterClient } from './openrouter.client';
import { OrcamentoAgenteService } from './orcamento-agente.service';
import { linhasDaPlanilha, linhasDoTexto } from './planilha';

const TAMANHO_MAXIMO = 5 * 1024 * 1024;

class CriarOrcamentoDto {
  /** O pedido colado. Ausente quando vem a planilha. */
  @IsOptional()
  @IsString({ message: 'Pedido inválido' })
  @MaxLength(300_000, { message: 'Pedido muito longo' })
  texto?: string;

  @Type(() => Number)
  @IsInt({ message: 'Empresa inválida' })
  @Min(1, { message: 'Empresa inválida' })
  codemp!: number;

  /** Cliente, para o preço sair da tabela dele. */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Cliente inválido' })
  @Min(1, { message: 'Cliente inválido' })
  codparc?: number;
}

@ApiTags('orcamento-agente')
@ApiBearerAuth()
@Controller('orcamento-agente')
export class OrcamentoAgenteController {
  constructor(
    private readonly service: OrcamentoAgenteService,
    private readonly modelo: OpenRouterClient,
  ) {}

  @Post()
  @RequirePermission(PERMISSOES.ORCAMENTO_AGENTE_USAR)
  // 200 e não 201: o cliente trata qualquer outro código como erro.
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor('arquivo', { limits: { fileSize: TAMANHO_MAXIMO } }),
  )
  @ApiConsumes('multipart/form-data', 'application/json')
  @ApiOperation({
    summary:
      'Começa o orçamento de um pedido (texto ou planilha). Devolve o id para acompanhar.',
  })
  async criar(
    @Body() body: CriarOrcamentoDto,
    @UploadedFile() arquivo: Express.Multer.File | undefined,
    @UsuarioLogado() usuario: Sessao,
  ) {
    const linhas = arquivo
      ? await linhasDaPlanilha(arquivo)
      : linhasDoTexto(body.texto ?? '');

    return this.service.criar({
      dono: usuario.id,
      linhas,
      codemp: body.codemp,
      codparc: usuario.codparc ?? body.codparc,
    });
  }

  // Antes de `:id`, senão `modelos` cai na consulta de orçamento.
  @Get('modelos')
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({ summary: 'Modelos do OpenRouter, para o painel escolher.' })
  async modelos() {
    return { modelos: await this.modelo.modelos() };
  }

  @Get(':id')
  @RequirePermission(PERMISSOES.ORCAMENTO_AGENTE_USAR)
  @ApiOperation({ summary: 'Progresso e itens já resolvidos do orçamento.' })
  consultar(
    @Param('id', ParseUUIDPipe) id: string,
    @UsuarioLogado() usuario: Sessao,
  ) {
    return this.service.consultar(id, usuario.id);
  }
}

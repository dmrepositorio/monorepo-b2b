import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { VisitRegistrationService } from './visit-registration.service';
import {
  CreateVisitRegistrationDto,
  ListVisitRegistrationsDto,
} from './dto/visit-registration.dto';
import {
  RequirePermission,
  Sessao,
  UsuarioLogado,
} from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { AcessoService } from '../../common/auth/acesso.service';

/**
 * Cadastro de cliente levantado em visita — o que era o Google Forms
 * "VISITAS CLIENTES SOCIAL DISTRIBUIDORA".
 *
 * Grava só no Postgres: é ficha de levantamento, não cadastro de parceiro no
 * ERP.
 */
@ApiTags('visit-registrations')
@Controller('visit-registrations')
export class VisitRegistrationController {
  constructor(
    private readonly service: VisitRegistrationService,
    private readonly acesso: AcessoService,
  ) {}

  @Get()
  @RequirePermission(PERMISSOES.CADASTRO_VISITA_VER)
  @ApiOperation({ summary: 'Cadastros que o vendedor já enviou.' })
  async listar(
    @Query() query: ListVisitRegistrationsDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    return this.service.doVendedor(
      this.acesso.vendedor(usuario, query.seller_code),
      query.limit,
    );
  }

  @Post()
  @RequirePermission(PERMISSOES.CADASTRO_VISITA_CRIAR)
  // 200 e não o 201 padrão do Nest: o RestClient do app trata qualquer outro
  // código como erro, e o cadastro gravava mas aparecia como falha na tela.
  @HttpCode(HttpStatus.OK)
  // multipart porque as fotos da fachada/interior vêm junto com a ficha.
  @UseInterceptors(FilesInterceptor('fotos', 10))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Grava a ficha da visita com as fotos.' })
  async criar(
    @Body() body: CreateVisitRegistrationDto,
    @UploadedFiles() fotos: Express.Multer.File[],
    @UsuarioLogado() usuario: Sessao,
  ) {
    // A ficha é de quem está logado, não de quem o app diz que é.
    if (!this.acesso.backOffice(usuario)) {
      body.seller_code = this.acesso.vendedor(usuario);
      body.seller_name = usuario.nome;
    }
    return this.service.criar(body, fotos);
  }
}

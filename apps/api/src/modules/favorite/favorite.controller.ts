import {
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { FavoriteService } from './favorite.service';
import {
  Autenticado,
  Sessao,
  UsuarioLogado,
} from '../../common/auth/session.decorator';

/**
 * Favorito de produto, por conta logada.
 *
 * Sem permissão nova: o coração é da sessão, não de um perfil. Quem entra
 * marca o próprio; não há tela de "favoritos dos outros".
 */
@ApiTags('favorites')
@ApiBearerAuth()
@Autenticado()
@Controller('favorites')
export class FavoriteController {
  constructor(private readonly favoriteService: FavoriteService) {}

  @Get()
  @ApiOperation({ summary: 'Códigos de produto que o usuário marcou.' })
  async listar(@UsuarioLogado() usuario: Sessao) {
    return this.favoriteService.listar(usuario.id);
  }

  @Put(':codprod')
  @ApiOperation({ summary: 'Marca o produto. Idempotente.' })
  async marcar(
    @UsuarioLogado() usuario: Sessao,
    @Param('codprod', ParseIntPipe) codprod: number,
  ) {
    return this.favoriteService.marcar(usuario.id, codprod);
  }

  @Delete(':codprod')
  @ApiOperation({ summary: 'Desmarca o produto. Idempotente.' })
  async desmarcar(
    @UsuarioLogado() usuario: Sessao,
    @Param('codprod', ParseIntPipe) codprod: number,
  ) {
    return this.favoriteService.desmarcar(usuario.id, codprod);
  }
}

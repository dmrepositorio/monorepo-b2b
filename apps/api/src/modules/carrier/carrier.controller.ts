import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { SankhyaRepository } from '../sankhya/sankhya.repository';
import {
  RequirePermission,
  Sessao,
  UsuarioLogado,
} from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';

class ListCarriersDto {
  @IsOptional()
  @IsString()
  @MaxLength(60)
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

class OpcoesFreteDto {
  @Type(() => Number)
  @IsInt({ message: 'Cliente inválido' })
  @Min(1, { message: 'Cliente inválido' })
  codparc!: number;

  /** Total do carrinho: decide CIF/FOB e o pedido mínimo da transportadora. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Total inválido' })
  @Min(0, { message: 'Total inválido' })
  total?: number;
}

/**
 * Transportadoras do ERP para o pedido.
 *
 * Busca e não lista fixa: são 610 ativas, e o seletor filtra enquanto o
 * cliente digita. Sem escolha, o ERP usa a do cadastro do cliente.
 */
@ApiTags('carriers')
@RequirePermission(PERMISSOES.PEDIDOS_CRIAR)
@Controller('carriers')
export class CarrierController {
  constructor(private readonly repo: SankhyaRepository) {}

  /**
   * As opções de entrega do cliente, como o ERP mostra: só as que atendem a
   * cidade dele, cada uma com o frete e quem paga. É o que o pedido usa — a
   * busca livre abaixo listava as 610 sem saber se atendiam a cidade.
   */
  @Get('opcoes')
  @ApiOperation({
    summary: 'Transportadoras que atendem a cidade do cliente, com frete calculado pelo ERP.',
  })
  async opcoes(@Query() query: OpcoesFreteDto, @UsuarioLogado() usuario: Sessao) {
    const linhas = await this.repo.findOpcoesFrete(
      usuario.codparc ?? query.codparc,
      query.total ?? 0,
    );

    return linhas.map((l) => ({
      codparc: Number(l.codparc),
      nome: l.nome?.trim() ?? '',
      descricao: l.descricao?.trim() || null,
      tipo: l.tipo,
      vlrfrete: Number(l.vlrfrete ?? 0),
      // C = a Social paga; F = o cliente paga; S/R = sem frete (retirada).
      cif_fob: l.cif_fob,
      // Pedido a partir do qual a transportadora vira CIF (0 = sem mínimo).
      minimo_cif: Number(l.minimo_cif ?? 0),
      padrao: l.padrao === 'S',
    }));
  }

  @Get()
  @ApiOperation({ summary: 'Transportadoras ativas (TGFPAR.TRANSPORTADORA = S).' })
  async list(@Query() query: ListCarriersDto) {
    return this.repo.findTransportadoras(query.search?.trim() ?? '', query.limit ?? 30);
  }
}

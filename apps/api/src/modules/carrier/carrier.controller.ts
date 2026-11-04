import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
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
import { AcessoService } from '../../common/auth/acesso.service';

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

  /** Cidade de entrega escolhida; sem ela, a do cadastro do cliente. */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Cidade inválida' })
  @Min(1, { message: 'Cidade inválida' })
  codcid?: number;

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
  constructor(
    private readonly repo: SankhyaRepository,
    private readonly acesso: AcessoService,
  ) {}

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
    const codparc = await this.acesso.cliente(usuario, query.codparc);

    // Entrega só na UF do cliente (fiscal): cidade de fora não ganha frete.
    if (query.codcid) {
      const local = await this.repo.findUfDoParceiro(codparc);
      const cidades = local ? await this.repo.findCidadesDaUf(local.coduf) : [];
      if (!cidades.some((c) => Number(c.codcid) === query.codcid)) {
        throw new BadRequestException(
          `A entrega precisa ser em cidade de ${local?.uf ?? 'mesma UF do cliente'}.`,
        );
      }
    }

    const linhas = await this.repo.findOpcoesFrete(codparc, query.total ?? 0, query.codcid);

    // A view repete a transportadora que tem mais de um tipo de frete
    // (ex.: SOCIAL EXPRESSO como Social e como terceirizada). Vem ordenada
    // por prioridade, então fica a primeira de cada CODPARC — repetida, a
    // tela não sabe qual das duas o vendedor escolheu.
    const vistos = new Set<number>();
    const unicas = linhas.filter((l) => {
      const codparc = Number(l.codparc);
      if (vistos.has(codparc)) return false;
      vistos.add(codparc);
      return true;
    });

    return unicas.map((l) => ({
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

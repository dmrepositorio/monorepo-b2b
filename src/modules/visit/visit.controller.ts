import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { VisitService } from './visit.service';
import { CreateVisitDto, ListVisitsDto, UpdateVisitDto } from './dto/visit.dto';

@ApiTags('visits')
@Controller('visits')
export class VisitController {
  constructor(private readonly visitService: VisitService) {}

  @Get()
  @ApiOperation({ summary: 'Agenda de visitas do vendedor.' })
  async list(@Query() query: ListVisitsDto) {
    return this.visitService.findBySeller(query.seller_id, query.status);
  }

  // Antes de :id, senão o ParseIntPipe pega "count".
  @Get('count')
  @ApiOperation({ summary: 'Visitas agendadas daqui pra frente (dashboard).' })
  async count(@Query() query: ListVisitsDto) {
    return this.visitService.countUpcoming(query.seller_id);
  }

  // 200 em vez do 201 padrão do Nest: o app trata != 200 como erro.
  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Agenda uma visita.' })
  async create(@Body() dto: CreateVisitDto) {
    return this.visitService.create(dto);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Altera ou conclui/cancela uma visita.' })
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateVisitDto,
  ) {
    return this.visitService.update(id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Exclui uma visita.' })
  async remove(@Param('id', ParseIntPipe) id: number) {
    return this.visitService.remove(id);
  }
}

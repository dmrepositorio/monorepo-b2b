import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ExampleSumQueryDto } from './dto/example-sum-query.dto';

@ApiTags('demo')
@Controller('demo')
export class DemoController {
  @Get('sum')
  @ApiOperation({
    summary: 'Endpoint de exemplo (valida query com class-validator).',
    description:
      'Retorna a soma de `a` e `b`. Serve para validar o wrapper/erros padrão do API.',
  })
  sum(@Query() query: ExampleSumQueryDto) {
    return { sum: query.a + query.b };
  }
}


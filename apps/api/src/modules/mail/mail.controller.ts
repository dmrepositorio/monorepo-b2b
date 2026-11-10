import { BadRequestException, Body, Controller, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { MailService } from './mail.service';
import { TestarSmtpDto } from '../settings/settings.dto';
import { RequirePermission } from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';

/** Fica aqui, e não em settings, porque settings não pode depender de mail. */
@ApiTags('settings')
@Controller('settings/smtp')
export class MailController {
  constructor(private readonly mail: MailService) {}

  @Post('teste')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({ summary: 'Envia um e-mail de teste com o SMTP atual.' })
  async testar(@Body() body: TestarSmtpDto) {
    try {
      await this.mail.sendTest(body.email);
    } catch (err) {
      throw new BadRequestException(
        `Falha no envio: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    return { enviado: true };
  }
}

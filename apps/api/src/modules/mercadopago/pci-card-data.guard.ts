import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';

/**
 * Nomes normalizados (minúsculas, apenas alfanuméricos) de campos que sugerem
 * dados sensíveis de cartão (PAN, CVV/CVC ou validade) — D6 / PCI-DSS.
 */
const CAMPOS_PROIBIDOS_CARTAO = new Set([
  // Número do cartão / PAN
  'cardnumber',
  'pan',
  'cardpan',
  'numerocartao',
  'numerodocartao',
  'creditcardnumber',
  'debitcardnumber',
  'ccnumber',
  'cardno',
  'cardnum',
  // Código de segurança / CVV / CVC
  'cvv',
  'cvv2',
  'cvc',
  'cvc2',
  'cid',
  'securitycode',
  'codigoseguranca',
  'codigodeseguranca',
  'cardsecuritycode',
  'verificationvalue',
  // Validade / expiração
  'expirationmonth',
  'expirationyear',
  'expirationdate',
  'expmonth',
  'expyear',
  'expdate',
  'validade',
  'datavalidade',
  'mesvalidade',
  'anovalidade',
  'expiry',
  'expirymonth',
  'expiryyear',
  'expirydate',
  'cardexpiration',
  'cardexpiry',
]);

function normalizarChave(chave: string): string {
  return chave.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Varre recursivamente objetos/arrays em busca de campos proibidos de cartão.
 * Nunca retorna nem loga nomes ou valores encontrados.
 */
export function contemCamposProibidosCartao(valor: unknown, profundidade = 0): boolean {
  if (!valor || typeof valor !== 'object' || profundidade > 6) return false;

  if (Array.isArray(valor)) {
    return valor.some((item) => contemCamposProibidosCartao(item, profundidade + 1));
  }

  for (const [chave, conteudo] of Object.entries(valor as Record<string, unknown>)) {
    const norm = normalizarChave(chave);
    if (CAMPOS_PROIBIDOS_CARTAO.has(norm)) return true;
    if (norm === 'card' && conteudo !== null && conteudo !== undefined) return true;
    if (contemCamposProibidosCartao(conteudo, profundidade + 1)) return true;
  }

  return false;
}

/**
 * Guard executado ANTES do ValidationPipe global na rota de pagamento (D6).
 *
 * Rejeita explicitamente com HTTP 400 (string simples -> `HttpExceptionFilter`
 * devolve 400 `bad_request` em vez de 412 com nomes de campos) e NUNCA loga o
 * corpo recebido.
 */
@Injectable()
export class PciCardDataGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();

    if (
      contemCamposProibidosCartao(req.body) ||
      contemCamposProibidosCartao(req.query)
    ) {
      throw new BadRequestException(
        'Dados diretos de cartão não são aceitos pela API. Envie apenas o token gerado pelo Mercado Pago.',
      );
    }

    return true;
  }
}

import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { empresaPadraoErp } from '../erp/erp-config.store';
import {
  AmbienteGateway,
  ConfigGateway,
  configGateway,
  definirGateway,
  definirNotaModelo,
  notaModeloGateway,
} from './gateway-config.store';
import { GatewayClient, GatewayError } from './gateway.client';

export const GATEWAY = {
  ambiente: 'gateway_ambiente',
  clientId: 'gateway_client_id',
  clientSecret: 'gateway_client_secret',
  xToken: 'gateway_x_token',
  notaModelo: 'gateway_nota_modelo',
} as const;

const CHAVES = Object.values(GATEWAY);

export type SalvarGateway = {
  /** Vazio apaga as credenciais do Gateway. */
  clientId?: string;
  /** Vazio mantém o gravado (mesmo client_id). */
  clientSecret?: string;
  /** Vazio mantém o gravado (mesmo client_id). */
  xToken?: string;
  ambiente?: AmbienteGateway;
  /** Para gravar produção é preciso digitar PRODUCAO. */
  confirmar?: string;
  /** Null apaga. */
  notaModelo?: number | null;
};

/**
 * Credenciais da API Gateway do Sankhya pelo painel.
 *
 * O `client_secret` e o `X-Token` nunca voltam para a tela. Credencial nova é
 * testada com um login antes de gravar. A nota modelo vale sozinha: é o
 * número do Modelo de Notas e Pedidos que o Gateway exige ao incluir pedido.
 */
@Injectable()
export class GatewayPainelService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: GatewayClient,
  ) {}

  async onModuleInit() {
    await this.carregar();
  }

  async carregar() {
    const linhas = await this.prisma.settings.findMany({
      where: { chave: { in: CHAVES } },
    });
    const v = (chave: string) =>
      linhas.find((l) => l.chave === chave)?.valor?.trim() || null;

    const clientId = v(GATEWAY.clientId);
    const ambiente = v(GATEWAY.ambiente);
    const notaModelo = Number(v(GATEWAY.notaModelo));

    definirGateway(
      clientId && (ambiente === 'sandbox' || ambiente === 'producao')
        ? {
            ambiente,
            clientId,
            clientSecret: v(GATEWAY.clientSecret) ?? '',
            xToken: v(GATEWAY.xToken) ?? '',
          }
        : null,
    );
    definirNotaModelo(Number.isInteger(notaModelo) && notaModelo > 0 ? notaModelo : null);
  }

  /** O que vale hoje, sem os segredos. */
  ver() {
    const c = configGateway();
    return {
      configurado: !!c,
      ambiente: c?.ambiente ?? null,
      client_id: c?.clientId ?? null,
      client_secret_configurado: !!c?.clientSecret,
      x_token_configurado: !!c?.xToken,
      nota_modelo: notaModeloGateway(),
    };
  }

  async salvar(dados: SalvarGateway) {
    const atual = configGateway();
    const gravacoes: [string, string][] = [];

    if (dados.notaModelo !== undefined) {
      const n = dados.notaModelo === null ? null : Number(dados.notaModelo);
      if (n !== null && !(Number.isInteger(n) && n > 0 && n <= 2_147_483_647)) {
        throw new BadRequestException('Número da nota modelo inválido.');
      }
      gravacoes.push([GATEWAY.notaModelo, n ? String(n) : '']);
    }

    if (dados.clientId !== undefined) {
      const clientId = dados.clientId.trim();

      if (!clientId) {
        gravacoes.push(
          [GATEWAY.clientId, ''],
          [GATEWAY.clientSecret, ''],
          [GATEWAY.xToken, ''],
          [GATEWAY.ambiente, ''],
        );
      } else {
        const ambiente = dados.ambiente;
        if (ambiente !== 'sandbox' && ambiente !== 'producao') {
          throw new BadRequestException('Diga se as credenciais são de sandbox ou de produção.');
        }

        const mesmoCliente = atual?.clientId === clientId;
        const clientSecret = dados.clientSecret?.trim() || (mesmoCliente ? atual!.clientSecret : '');
        const xToken = dados.xToken?.trim() || (mesmoCliente ? atual!.xToken : '');
        if (!clientSecret) throw new BadRequestException('Informe o Client Secret.');
        if (!xToken) throw new BadRequestException('Informe o X-Token.');

        const mudou =
          !atual ||
          atual.ambiente !== ambiente ||
          atual.clientId !== clientId ||
          atual.clientSecret !== clientSecret ||
          atual.xToken !== xToken;

        if (ambiente === 'producao' && mudou && dados.confirmar !== 'PRODUCAO') {
          throw new BadRequestException(
            'Produção: pedidos e cadastros enviados pelo Gateway serão REAIS. ' +
              'Para continuar, digite PRODUCAO na confirmação.',
          );
        }

        if (mudou) {
          const cfg: ConfigGateway = { ambiente, clientId, clientSecret, xToken };
          try {
            await this.gateway.testarCredenciais(cfg);
          } catch (e) {
            const msg = e instanceof GatewayError ? e.message : (e as Error).message;
            throw new BadRequestException(`${msg}. Nada foi gravado.`);
          }
        }

        gravacoes.push(
          [GATEWAY.clientId, clientId],
          [GATEWAY.clientSecret, clientSecret],
          [GATEWAY.xToken, xToken],
          [GATEWAY.ambiente, ambiente],
        );
      }
    }

    await this.prisma.$transaction(
      gravacoes.map(([chave, valor]) =>
        valor
          ? this.prisma.settings.upsert({
              where: { chave },
              create: { chave, valor },
              update: { valor, updated_at: new Date() },
            })
          : this.prisma.settings.deleteMany({ where: { chave } }),
      ),
    );

    await this.carregar();
    return this.ver();
  }

  /** Faz login com o gravado e confere se a empresa padrão existe. */
  async testar(): Promise<{
    ok: boolean;
    empresa: { codemp: number; nome: string | null } | null;
    erro: string | null;
  }> {
    if (!configGateway()) {
      return { ok: false, empresa: null, erro: 'Gateway não configurado.' };
    }
    const codemp = empresaPadraoErp();
    try {
      type Empresa = { codigoEmpresa: number; nomeFantasia?: string; razaoSocial?: string };
      for await (const pagina of this.gateway.paginar<Empresa>('/v1/empresas', 'empresas', {}, 20)) {
        const e = pagina.find((x) => Number(x.codigoEmpresa) === codemp);
        if (e) {
          return {
            ok: true,
            empresa: { codemp, nome: e.nomeFantasia || e.razaoSocial || null },
            erro: null,
          };
        }
      }
      return {
        ok: false,
        empresa: { codemp, nome: null },
        erro: `Conectou, mas a empresa ${codemp} não existe neste Sankhya.`,
      };
    } catch (e) {
      return { ok: false, empresa: null, erro: (e as Error)?.message || 'Falha no Gateway.' };
    }
  }
}

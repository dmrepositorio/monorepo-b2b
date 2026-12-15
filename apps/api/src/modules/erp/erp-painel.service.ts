import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { SankhyaService } from '../sankhya/sankhya.service';
import {
  AmbienteErp,
  conexaoErp,
  definirErpPainel,
  empresaPadraoErp,
  normalizarUrlErp,
  origemEmpresaPadrao,
} from './erp-config.store';

export const ERP = {
  url: 'erp_url',
  usuario: 'erp_usuario',
  senha: 'erp_senha',
  ambiente: 'erp_ambiente',
  codemp: 'empresa_padrao_codemp',
} as const;

const CHAVES = Object.values(ERP);

/** Quanto tempo a mesma credencial recusada fica sem nova tentativa. */
const BLOQUEIO_RECUSA_MS = 30 * 60_000;

export type SalvarErp = {
  url?: string;
  usuario?: string;
  senha?: string;
  ambiente?: AmbienteErp;
  /** Para gravar produção é preciso digitar PRODUCAO. */
  confirmar?: string;
  codemp?: number | null;
};

/**
 * Integração com o ERP (Sankhya) pelo painel.
 *
 * Senha errada repetida bloqueia o usuário no Sankhya. Por isso:
 *  - a credencial nova é testada com **um** login antes de gravar;
 *  - a mesma credencial recusada não é tentada de novo por 30 minutos;
 *  - gravar sem mudar a conexão não faz login nenhum.
 */
@Injectable()
export class ErpPainelService implements OnModuleInit {
  private readonly logger = new Logger(ErpPainelService.name);
  private recusadas = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly sankhya: SankhyaService,
  ) {}

  async onModuleInit() {
    await this.carregar();
  }

  /** Lê o painel do banco e aplica. */
  async carregar() {
    const linhas = await this.prisma.settings.findMany({
      where: { chave: { in: CHAVES } },
    });
    const v = (chave: string) =>
      linhas.find((l) => l.chave === chave)?.valor?.trim() || null;

    const url = v(ERP.url);
    const ambiente = v(ERP.ambiente);
    const codemp = Number(v(ERP.codemp));

    definirErpPainel({
      conexao: url
        ? {
            url,
            usuario: v(ERP.usuario) ?? '',
            senha: v(ERP.senha) ?? '',
            ambiente:
              ambiente === 'producao' || ambiente === 'homologacao' ? ambiente : null,
          }
        : null,
      codemp: Number.isInteger(codemp) && codemp > 0 ? codemp : null,
    });
  }

  /** O que vale hoje, sem a senha. */
  ver() {
    const c = conexaoErp();
    return {
      origem: c.origem,
      url: c.url || null,
      usuario: c.usuario || null,
      senha_configurada: !!c.senha,
      ambiente: c.ambiente,
      codemp: empresaPadraoErp(),
      codemp_origem: origemEmpresaPadrao(),
      login_suspenso: this.sankhya.loginSuspenso,
    };
  }

  async salvar(dados: SalvarErp) {
    const atual = conexaoErp();
    const gravacoes: [string, string][] = [];
    let sessaoTeste: { sessao: string; usuario: string } | null = null;

    // Empresa padrão: vale sozinha, sem tocar na conexão.
    if (dados.codemp !== undefined) {
      const n = dados.codemp === null ? null : Number(dados.codemp);
      if (n !== null && !(Number.isInteger(n) && n > 0 && n <= 99999)) {
        throw new BadRequestException('Código da empresa inválido.');
      }
      gravacoes.push([ERP.codemp, n ? String(n) : '']);
    }

    if (dados.url !== undefined) {
      const urlBruta = dados.url.trim();

      if (!urlBruta) {
        // Sem endereço no painel: volta a valer o .env.
        gravacoes.push([ERP.url, ''], [ERP.usuario, ''], [ERP.senha, ''], [ERP.ambiente, '']);
      } else {
        const url = normalizarUrlErp(urlBruta);
        if (!url) {
          throw new BadRequestException(
            'Endereço inválido. Use o formato http://servidor:porta/mge',
          );
        }
        const usuario = dados.usuario?.trim() ?? '';
        if (!usuario) throw new BadRequestException('Informe o usuário técnico.');

        const ambiente = dados.ambiente;
        if (ambiente !== 'homologacao' && ambiente !== 'producao') {
          throw new BadRequestException('Diga se este Sankhya é homologação ou produção.');
        }

        // Senha vazia mantém a do painel, mas só para o mesmo usuário.
        const senhaNova = dados.senha?.trim() ?? '';
        const mesmoUsuario = atual.origem === 'painel' && atual.usuario === usuario;
        const senha = senhaNova || (mesmoUsuario ? atual.senha : '');
        if (!senha) throw new BadRequestException('Informe a senha do usuário técnico.');

        const conexaoMudou =
          atual.origem !== 'painel' ||
          atual.url !== url ||
          atual.usuario !== usuario ||
          atual.senha !== senha;

        if (
          ambiente === 'producao' &&
          (conexaoMudou || atual.ambiente !== 'producao') &&
          dados.confirmar !== 'PRODUCAO'
        ) {
          throw new BadRequestException(
            'Produção: pedidos, Pix, check-ins e cadastros feitos aqui serão REAIS. ' +
              'Para continuar, digite PRODUCAO na confirmação.',
          );
        }

        if (conexaoMudou) {
          sessaoTeste = await this.testarLogin(url, usuario, senha);
        }

        gravacoes.push(
          [ERP.url, url],
          [ERP.usuario, usuario],
          [ERP.senha, senha],
          [ERP.ambiente, ambiente],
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

    // A sessão do teste só provou a senha: libera a licença no ERP.
    if (sessaoTeste) this.sankhya.liberarLicenca(sessaoTeste.sessao, sessaoTeste.usuario);

    return this.ver();
  }

  /**
   * Prova a conexão gravada com a sessão técnica e confere a empresa padrão.
   * Não faz login novo se a sessão já existe.
   */
  async testar(): Promise<{
    ok: boolean;
    empresa: { codemp: number; nome: string | null } | null;
    erro: string | null;
  }> {
    const codemp = empresaPadraoErp();
    if (this.sankhya.loginSuspenso) {
      return {
        ok: false,
        empresa: null,
        erro:
          'O ERP recusou o usuário técnico e a API parou de tentar para não bloqueá-lo. ' +
          'Corrija a senha e salve de novo.',
      };
    }
    try {
      // O SankhyaService devolve os nomes de coluna em minúsculas.
      const linha = await this.sankhya.queryFirst<{ nome?: string | null }>(
        `SELECT NVL(NOMEFANTASIA, RAZAOSOCIAL) AS NOME FROM TSIEMP WHERE CODEMP = ${codemp}`,
      );
      if (!linha) {
        return {
          ok: false,
          empresa: { codemp, nome: null },
          erro: `Conectou, mas a empresa ${codemp} não existe neste Sankhya.`,
        };
      }
      return { ok: true, empresa: { codemp, nome: linha.nome ?? null }, erro: null };
    } catch (erro) {
      return {
        ok: false,
        empresa: null,
        erro: (erro as Error)?.message || 'Falha ao consultar o ERP.',
      };
    }
  }

  /** Um único login com a credencial nova. Recusa repetida não chega ao ERP. */
  private async testarLogin(url: string, usuario: string, senha: string) {
    const marca = createHash('sha256').update(`${url}\0${usuario}\0${senha}`).digest('hex');
    const agora = Date.now();
    for (const [k, ate] of this.recusadas) if (ate <= agora) this.recusadas.delete(k);
    if (this.recusadas.has(marca)) {
      throw new BadRequestException(
        'Esta mesma senha já foi recusada pelo Sankhya há pouco. Para não bloquear o ' +
          'usuário, confira a senha antes de tentar de novo.',
      );
    }

    const r = await this.sankhya.login(usuario, senha, url);
    if (r.session) return { sessao: r.session, usuario };

    if (r.indisponivel) {
      throw new BadRequestException(
        'O Sankhya não respondeu nesse endereço. Confira o endereço e a porta. Nada foi gravado.',
      );
    }
    if (r.invalidCredentials) {
      this.recusadas.set(marca, agora + BLOQUEIO_RECUSA_MS);
      this.logger.warn(`Credencial do ERP recusada no painel para ${usuario}.`);
      throw new BadRequestException(
        `O Sankhya recusou o login${r.motivo ? `: ${r.motivo}` : ''}. Nada foi gravado. ` +
          'Confira a senha antes de repetir: poucas tentativas erradas bloqueiam o usuário.',
      );
    }
    throw new BadRequestException('O Sankhya não devolveu sessão. Nada foi gravado.');
  }
}

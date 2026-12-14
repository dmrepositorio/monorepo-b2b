import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ARMAZENAMENTO,
  ArmazenamentoConfigService,
  normalizarPrefixo,
  REGIAO_PADRAO,
  validarEndpoint,
} from './armazenamento-config.service';

export type SalvarArmazenamento = {
  endpoint?: string;
  regiao?: string;
  path_style?: boolean;
  access_key?: string;
  secret_key?: string;
  bucket_produtos?: string;
  prefixo_produtos?: string;
  url_publica_produtos?: string;
};

export type EtapaTeste = { etapa: string; ok: boolean; detalhe?: string };

/** Código que não existe em nenhum ERP de verdade: o teste não pisa em foto real. */
export const CODIGO_TESTE = 999999999;

/** PNG 1×1 transparente. */
const PNG_TESTE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

/**
 * O que a tela Configurações → Integrações faz com o armazenamento: mostrar,
 * gravar e testar. A chave secreta nunca volta para o painel.
 */
@Injectable()
export class ArmazenamentoPainelService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ArmazenamentoConfigService,
  ) {}

  /** O que vale hoje, sem a chave secreta. */
  async ver() {
    const { conexao, origem, produtos } = await this.config.config();
    return {
      origem,
      endpoint: conexao?.endpoint ?? null,
      regiao: conexao?.regiao ?? REGIAO_PADRAO,
      path_style: conexao?.pathStyle ?? true,
      access_key: conexao?.accessKey || null,
      secret_configurada: !!conexao?.secretKey,
      bucket_produtos: produtos.bucket,
      prefixo_produtos: produtos.prefixo,
      url_publica_produtos: produtos.urlPublica,
      exemplo_foto: this.config.urlFoto(produtos, `${produtos.prefixo}240_1.png`),
    };
  }

  /**
   * Grava pelo painel. Endereço vazio apaga a conexão do painel e volta a
   * valer o `.env`. Chave secreta vazia mantém a gravada.
   */
  async salvar(dados: SalvarArmazenamento) {
    const valores: [string, string][] = [];
    const endpointBruto = dados.endpoint?.trim() ?? '';

    if (endpointBruto) {
      let endpoint: string;
      try {
        endpoint = validarEndpoint(endpointBruto);
      } catch (erro) {
        throw new BadRequestException((erro as Error).message);
      }

      const accessKey = dados.access_key?.trim() ?? '';
      if (!accessKey) throw new BadRequestException('Informe a chave de acesso.');

      const secret = dados.secret_key?.trim();
      if (!secret) {
        const gravada = await this.prisma.settings.findUnique({
          where: { chave: ARMAZENAMENTO.secret_key },
        });
        if (!gravada?.valor?.trim()) {
          throw new BadRequestException('Informe a chave secreta.');
        }
      } else {
        valores.push([ARMAZENAMENTO.secret_key, secret]);
      }

      valores.push(
        [ARMAZENAMENTO.endpoint, endpoint],
        [ARMAZENAMENTO.regiao, dados.regiao?.trim() || REGIAO_PADRAO],
        [ARMAZENAMENTO.path_style, dados.path_style === false ? 'false' : 'true'],
        [ARMAZENAMENTO.access_key, accessKey],
      );
    } else {
      // Sem endereço não há conexão no painel: nada dela fica valendo sozinho.
      valores.push(
        [ARMAZENAMENTO.endpoint, ''],
        [ARMAZENAMENTO.regiao, ''],
        [ARMAZENAMENTO.path_style, ''],
        [ARMAZENAMENTO.access_key, ''],
        [ARMAZENAMENTO.secret_key, ''],
      );
    }

    const bucket = dados.bucket_produtos?.trim() ?? '';
    if (bucket && !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) {
      throw new BadRequestException(
        'Bucket inválido: use letras minúsculas, números, ponto ou hífen.',
      );
    }

    const url = dados.url_publica_produtos?.trim() ?? '';
    if (url) {
      try {
        const u = new URL(url);
        if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error();
      } catch {
        throw new BadRequestException(
          'Link público inválido. Exemplo: https://s3.exemplo.com/produtos/Img_Produtos/',
        );
      }
    }

    valores.push(
      [ARMAZENAMENTO.bucket_produtos, bucket],
      [
        ARMAZENAMENTO.prefixo_produtos,
        dados.prefixo_produtos?.trim() ? normalizarPrefixo(dados.prefixo_produtos) : '',
      ],
      [ARMAZENAMENTO.url_publica_produtos, url],
    );

    await this.prisma.$transaction(
      valores.map(([chave, valor]) =>
        valor
          ? this.prisma.settings.upsert({
              where: { chave },
              create: { chave, valor },
              update: { valor, updated_at: new Date() },
            })
          : this.prisma.settings.deleteMany({ where: { chave } }),
      ),
    );

    this.config.invalidar();
    return this.ver();
  }

  /**
   * Prova a integração gravada de ponta a ponta: envia uma foto de teste,
   * abre o link público sem login e apaga a foto.
   */
  async testar(): Promise<{ ok: boolean; url: string | null; etapas: EtapaTeste[] }> {
    this.config.invalidar();
    const { produtos } = await this.config.config();
    const cliente = await this.config.cliente();
    const etapas: EtapaTeste[] = [];
    const chave = `${produtos.prefixo}${CODIGO_TESTE}_1.png`;
    const url = this.config.urlFoto(produtos, chave);
    const fim = () => ({ ok: etapas.every((e) => e.ok), url, etapas });

    if (!cliente) {
      etapas.push({ etapa: 'Conexão', ok: false, detalhe: 'Nenhuma conexão configurada.' });
      return fim();
    }

    try {
      const existe = await cliente.bucketExists(produtos.bucket);
      etapas.push({
        etapa: `Bucket ${produtos.bucket}`,
        ok: existe,
        detalhe: existe ? undefined : 'Não existe ou a chave não tem acesso.',
      });
      if (!existe) return fim();
    } catch (erro) {
      etapas.push({ etapa: 'Conexão', ok: false, detalhe: mensagem(erro) });
      return fim();
    }

    try {
      await cliente.putObject(produtos.bucket, chave, PNG_TESTE, PNG_TESTE.length, {
        'Content-Type': 'image/png',
      });
      etapas.push({ etapa: `Envio de ${chave}`, ok: true });
    } catch (erro) {
      etapas.push({ etapa: `Envio de ${chave}`, ok: false, detalhe: mensagem(erro) });
      return fim();
    }

    if (!url) {
      etapas.push({ etapa: 'Link público', ok: false, detalhe: 'Link público não configurado.' });
    } else {
      try {
        const resposta = await fetch(url, { signal: AbortSignal.timeout(15_000) });
        etapas.push({
          etapa: 'Link público, sem login',
          ok: resposta.ok,
          detalhe: resposta.ok ? undefined : `Respondeu ${resposta.status}.`,
        });
      } catch (erro) {
        etapas.push({ etapa: 'Link público, sem login', ok: false, detalhe: mensagem(erro) });
      }
    }

    try {
      await cliente.removeObject(produtos.bucket, chave);
      etapas.push({ etapa: 'Exclusão da foto de teste', ok: true });
    } catch (erro) {
      etapas.push({ etapa: 'Exclusão da foto de teste', ok: false, detalhe: mensagem(erro) });
    }

    return fim();
  }
}

function mensagem(erro: unknown): string {
  const e = erro as { code?: string; message?: string };
  return [e?.code, e?.message].filter(Boolean).join(': ') || 'erro desconhecido';
}

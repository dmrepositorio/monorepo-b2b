import { Injectable } from '@nestjs/common';
import { Client } from 'minio';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Integração de armazenamento (S3).
 *
 * Qualquer serviço compatível com S3 serve: Silo, MinIO, AWS, R2. Cada empresa
 * que usa o B2B aponta para o seu pelo painel (Configurações → Integrações),
 * sem gerar imagem nova nem mexer no servidor.
 *
 * Regra de origem, a mesma do SMTP: endereço gravado no painel manda na
 * conexão inteira; sem ele, vale o `.env` (MINIO_*). Misturar os dois daria a
 * chave de um servidor com o endereço de outro.
 *
 * Os campos das fotos de produto (bucket, pasta, link público) valem um a um:
 * o que o painel não preencher cai no `.env` (PRODUTO_IMG_*).
 */
export const ARMAZENAMENTO = {
  endpoint: 'armazenamento_endpoint',
  regiao: 'armazenamento_regiao',
  path_style: 'armazenamento_path_style',
  access_key: 'armazenamento_access_key',
  secret_key: 'armazenamento_secret_key',
  bucket_produtos: 'armazenamento_bucket_produtos',
  prefixo_produtos: 'armazenamento_prefixo_produtos',
  url_publica_produtos: 'armazenamento_url_publica_produtos',
} as const;

const CHAVES = Object.values(ARMAZENAMENTO);

/** A configuração muda pelo painel; 30 s segura a leitura sem ficar velha. */
const VALIDADE_MS = 30_000;

export const REGIAO_PADRAO = 'us-east-1';
const BUCKET_PRODUTOS_PADRAO = 'produtos';
const PREFIXO_PRODUTOS_PADRAO = 'Img_Produtos/';

export type ConexaoArmazenamento = {
  /** Com esquema: `https://s3.exemplo.com` ou `http://minio:9000`. */
  endpoint: string;
  regiao: string;
  pathStyle: boolean;
  accessKey: string;
  secretKey: string;
};

export type FotosProduto = {
  bucket: string;
  /** Sempre termina em `/`, ou é vazio. */
  prefixo: string;
  /**
   * Endereço público até a pasta, terminado em `/`. O link de uma foto é este
   * endereço mais o nome do arquivo.
   */
  urlPublica: string | null;
};

export type ConfigArmazenamento = {
  conexao: ConexaoArmazenamento | null;
  origem: 'painel' | 'env' | null;
  produtos: FotosProduto;
};

export type Credenciais = { accessKey?: string; secretKey?: string };

const semBarraFinal = (s: string) => s.replace(/\/+$/, '');

export function normalizarPrefixo(prefixo: string): string {
  const p = prefixo.trim().replace(/^\/+/, '');
  return p && !p.endsWith('/') ? `${p}/` : p;
}

/**
 * `MINIO_ENDPOINT` antigo é só o host, com porta e SSL à parte. Aceita também
 * o endereço completo, que é como o painel grava.
 */
export function endpointDoEnv(env: NodeJS.ProcessEnv = process.env): string | null {
  const bruto = env.MINIO_ENDPOINT?.trim();
  if (!bruto) return null;
  if (/^https?:\/\//i.test(bruto)) return semBarraFinal(bruto);

  const ssl = env.MINIO_USE_SSL === 'true';
  const porta = Number(env.MINIO_PORT ?? (ssl ? 443 : 9000));
  const padrao = ssl ? 443 : 80;
  return `${ssl ? 'https' : 'http'}://${bruto}${porta === padrao ? '' : `:${porta}`}`;
}

/** Endereço do painel: só http(s), sem caminho nem barra final. */
export function validarEndpoint(endpoint: string): string {
  let url: URL;
  try {
    url = new URL(endpoint.trim());
  } catch {
    throw new Error('Endereço inválido. Use, por exemplo, https://s3.exemplo.com');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('O endereço precisa começar com https:// ou http://');
  }
  if (url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Informe só o endereço do servidor, sem pasta nem bucket.');
  }
  return semBarraFinal(url.origin);
}

/** Monta o cliente S3 a partir do endereço completo. */
export function criarCliente(
  conexao: ConexaoArmazenamento,
  credenciais?: Credenciais,
): Client {
  const url = new URL(conexao.endpoint);
  const ssl = url.protocol === 'https:';
  return new Client({
    endPoint: url.hostname,
    port: url.port ? Number(url.port) : ssl ? 443 : 80,
    useSSL: ssl,
    region: conexao.regiao,
    pathStyle: conexao.pathStyle,
    accessKey: credenciais?.accessKey?.trim() || conexao.accessKey,
    secretKey: credenciais?.secretKey?.trim() || conexao.secretKey,
  });
}

@Injectable()
export class ArmazenamentoConfigService {
  private cache: { valor: Promise<ConfigArmazenamento>; ate: number } | null = null;
  private clientes = new Map<string, Client>();

  constructor(private readonly prisma: PrismaService) {}

  /** Configuração em vigor. Lida no máximo a cada 30 s. */
  config(): Promise<ConfigArmazenamento> {
    const agora = Date.now();
    if (this.cache && this.cache.ate > agora) return this.cache.valor;

    const valor = this.ler().catch((erro) => {
      this.cache = null;
      throw erro;
    });
    this.cache = { valor, ate: agora + VALIDADE_MS };
    return valor;
  }

  /** Chamado ao salvar pelo painel: a próxima leitura já vê o novo. */
  invalidar() {
    this.cache = null;
    this.clientes.clear();
  }

  /**
   * Cliente S3 da conexão em vigor, ou null sem conexão. Credencial própria
   * (bucket com chave dele) gera outro cliente, guardado à parte.
   */
  async cliente(credenciais?: Credenciais): Promise<Client | null> {
    const { conexao } = await this.config();
    if (!conexao) return null;

    const chave = JSON.stringify([
      conexao,
      credenciais?.accessKey?.trim() ?? '',
      credenciais?.secretKey?.trim() ?? '',
    ]);
    let cliente = this.clientes.get(chave);
    if (!cliente) {
      cliente = criarCliente(conexao, credenciais);
      this.clientes.set(chave, cliente);
    }
    return cliente;
  }

  /** Link público de uma foto de produto, a partir da chave no bucket. */
  urlFoto(produtos: FotosProduto, objectKey: string): string | null {
    if (!produtos.urlPublica) return null;
    const nome = objectKey.startsWith(produtos.prefixo)
      ? objectKey.slice(produtos.prefixo.length)
      : objectKey;
    return `${produtos.urlPublica}${nome}`;
  }

  private async ler(): Promise<ConfigArmazenamento> {
    const linhas = await this.prisma.settings.findMany({
      where: { chave: { in: CHAVES } },
    });
    const painel = (chave: string) =>
      linhas.find((l) => l.chave === chave)?.valor?.trim() || null;

    const env = process.env;
    let conexao: ConexaoArmazenamento | null = null;
    let origem: ConfigArmazenamento['origem'] = null;

    const endpointPainel = painel(ARMAZENAMENTO.endpoint);
    if (endpointPainel) {
      origem = 'painel';
      conexao = {
        endpoint: endpointPainel,
        regiao: painel(ARMAZENAMENTO.regiao) ?? REGIAO_PADRAO,
        pathStyle: painel(ARMAZENAMENTO.path_style) !== 'false',
        accessKey: painel(ARMAZENAMENTO.access_key) ?? '',
        secretKey: painel(ARMAZENAMENTO.secret_key) ?? '',
      };
    } else {
      const endpoint = endpointDoEnv(env);
      if (endpoint) {
        origem = 'env';
        conexao = {
          endpoint,
          regiao: env.MINIO_REGION?.trim() || REGIAO_PADRAO,
          pathStyle: env.MINIO_PATH_STYLE !== 'false',
          accessKey: env.MINIO_ACCESS_KEY ?? '',
          secretKey: env.MINIO_SECRET_KEY ?? '',
        };
      }
    }

    const bucket =
      painel(ARMAZENAMENTO.bucket_produtos) ??
      (env.PRODUTO_IMG_BUCKET?.trim() || BUCKET_PRODUTOS_PADRAO);
    const prefixo = normalizarPrefixo(
      painel(ARMAZENAMENTO.prefixo_produtos) ??
        env.PRODUTO_IMG_PREFIX ??
        PREFIXO_PRODUTOS_PADRAO,
    );

    // Link público: o do painel; senão o do .env; senão o próprio endereço
    // do S3 (path-style: servidor/bucket/pasta).
    const urlPainel = painel(ARMAZENAMENTO.url_publica_produtos);
    const baseEnv = env.PRODUTO_IMG_BASE_URL?.trim();
    let urlPublica: string | null = null;
    if (urlPainel) urlPublica = `${semBarraFinal(urlPainel)}/`;
    else if (baseEnv) urlPublica = `${semBarraFinal(baseEnv)}/${bucket}/${prefixo}`;
    else if (conexao) urlPublica = `${conexao.endpoint}/${bucket}/${prefixo}`;

    return { conexao, origem, produtos: { bucket, prefixo, urlPublica } };
  }
}

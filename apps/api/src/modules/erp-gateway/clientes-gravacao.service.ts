import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ClientesErpService } from './clientes-erp.service';
import { GatewayClient, GatewayError } from './gateway.client';
import { LoadRecordsService } from './load-records.service';

/** Endereço de um CEP: chaves do ERP quando já há cliente nele, e o IBGE que o POST pede. */
export type EnderecoCep = {
  cep: string;
  codend: number | null;
  codbai: number | null;
  codcid: number | null;
  logradouro: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
  codigo_ibge: string | null;
};

/** O que o B2B grava num cliente. Ausente = não mexe. */
export type DadosCliente = {
  nome?: string;
  razao?: string;
  /** Só dígitos. */
  documento?: string;
  tipo?: 'F' | 'J';
  inscricao?: string;
  classificms?: string;
  email?: string | null;
  /** Só dígitos, com DDD. */
  telefone?: string | null;
  cep?: string;
  numero?: string | null;
  complemento?: string | null;
  /** OBSERVACOES inteiro (a referência já montada). */
  observacoes?: string;
  latitude?: number;
  longitude?: number;
  codvend?: number | null;
};

const VIACEP = 'https://viacep.com.br/ws';
const TIMEOUT_CEP_MS = 8000;

/** "62999998888" → DDD 62 e o número; sem DDD, tudo no número. */
export function separarTelefone(digitos: string): { telefoneDdd?: string; telefoneNumero?: string } {
  const d = digitos.replace(/\D/g, '').replace(/^0+/, '');
  if (!d) return {};
  if (d.length >= 10) return { telefoneDdd: d.slice(0, 2), telefoneNumero: d.slice(2) };
  return { telefoneNumero: d };
}

/**
 * Inclusão e alteração de clientes pela API REST (`POST` e
 * `PUT /v1/parceiros/clientes`). O endereço vai por nome + código IBGE e o
 * ERP resolve as chaves (CODEND, CODBAI, CODCID).
 *
 * Campos nativos sem atributo documentado (vendedor, classificação de ICMS,
 * observações) vão com o nome do dicionário, como a documentação permite.
 */
@Injectable()
export class ClientesGravacaoService {
  private readonly logger = new Logger(ClientesGravacaoService.name);

  /** Trocável nos testes. */
  fetch: typeof globalThis.fetch = (...a) => globalThis.fetch(...a);

  constructor(
    private readonly gateway: GatewayClient,
    private readonly lr: LoadRecordsService,
    private readonly clientes: ClientesErpService,
  ) {}

  /**
   * CEP em duas fontes: um cliente que já mora nele (dá as chaves e os nomes
   * em uso no ERP) e, se não houver, o ViaCEP (nomes e IBGE).
   */
  async endereco(cep: string): Promise<EnderecoCep> {
    const d = cep.replace(/\D/g, '');
    if (d.length !== 8) throw new BadRequestException('CEP deve ter 8 dígitos');

    const l = await this.lr.primeiro({
      entidade: 'Parceiro',
      campos: 'CEP,CODEND,CODBAI,CODCID',
      ligadas: {
        Endereco: 'NOMEEND',
        Bairro: 'NOMEBAI',
        Cidade: 'NOMECID,CODMUNFIS',
        'Cidade.UnidadeFederativa': 'UF',
      },
      expressao: 'TRIM(this.CEP) = ? AND this.CODEND > 0 AND this.CODBAI > 0 AND this.CODCID > 0',
      parametros: [{ valor: d, tipo: 'S' }],
      ordem: 'this.CODPARC DESC',
    });
    if (l?.Cidade_CODMUNFIS) {
      return {
        cep: d,
        codend: Number(l.CODEND),
        codbai: Number(l.CODBAI),
        codcid: Number(l.CODCID),
        logradouro: l.Endereco_NOMEEND,
        bairro: l.Bairro_NOMEBAI,
        cidade: l.Cidade_NOMECID,
        uf: l.Cidade_UnidadeFederativa_UF,
        codigo_ibge: l.Cidade_CODMUNFIS,
      };
    }

    const v = await this.viaCep(d);
    return {
      cep: d,
      codend: null,
      codbai: null,
      codcid: null,
      logradouro: v.logradouro || null,
      bairro: v.bairro || null,
      cidade: v.localidade || null,
      uf: v.uf || null,
      codigo_ibge: v.ibge || null,
    };
  }

  /** Inclui o cliente e devolve o código. */
  async incluir(c: DadosCliente): Promise<number> {
    if (!c.nome || !c.documento || !c.tipo || !c.cep) {
      throw new BadRequestException('Nome, documento, tipo e CEP são obrigatórios');
    }
    const end = await this.endereco(c.cep);
    const body = {
      tipo: c.tipo === 'F' ? 'PF' : 'PJ',
      cnpjCpf: c.documento,
      nome: c.nome,
      razao: c.razao ?? c.nome,
      ...(c.inscricao ? { ieRg: c.inscricao } : {}),
      ...(c.email ? { email: c.email } : {}),
      ...(c.telefone ? separarTelefone(c.telefone) : {}),
      endereco: this.corpoEndereco(end, c),
      ...this.camposNativos(c),
    };
    const r = await this.gravar(() =>
      this.gateway.post<{ codigoCliente?: number | string }>('/v1/parceiros/clientes', body),
    );
    const codigo = Number(r?.codigoCliente ?? 0);
    if (!codigo) throw new BadRequestException('O ERP não devolveu o código do cliente criado');
    return codigo;
  }

  /**
   * Altera o cliente. O endereço da API exige todos os campos: mudando CEP,
   * número, complemento ou coordenadas, ele vai inteiro, com o atual completando.
   */
  async alterar(codparc: number, c: DadosCliente): Promise<void> {
    const body: Record<string, unknown> = {};
    if (c.nome !== undefined) body.nome = c.nome;
    if (c.razao !== undefined) body.razao = c.razao;
    if (c.email !== undefined) body.email = c.email ?? '';
    if (c.telefone !== undefined) Object.assign(body, separarTelefone(c.telefone ?? ''));
    Object.assign(body, this.camposNativos(c));

    const mexeEndereco =
      c.cep !== undefined ||
      c.numero !== undefined ||
      c.complemento !== undefined ||
      c.latitude !== undefined;
    if (mexeEndereco) {
      const atual = await this.clientes.porCodigo(codparc);
      if (!atual) throw new NotFoundException('Cliente não encontrado');
      const end = await this.endereco(c.cep ?? atual.cep ?? '');
      body.endereco = this.corpoEndereco(end, {
        numero: c.numero !== undefined ? c.numero : (atual.numend as unknown as string | null),
        complemento: c.complemento !== undefined ? c.complemento : atual.complemento,
        latitude: c.latitude,
        longitude: c.longitude,
      });
    }
    if (Object.keys(body).length === 0) throw new BadRequestException('Nenhum campo para alterar');

    await this.gravar(() => this.gateway.put(`/v1/parceiros/clientes/${codparc}`, body));
  }

  private corpoEndereco(
    end: EnderecoCep,
    c: Pick<DadosCliente, 'numero' | 'complemento' | 'latitude' | 'longitude'>,
  ) {
    if (!end.codigo_ibge || !end.cidade || !end.uf) {
      throw new BadRequestException('CEP sem cidade conhecida: confira o CEP');
    }
    return {
      // CEP de cidade inteira não tem rua nem bairro: o ERP exige os dois.
      logradouro: end.logradouro || 'SEM LOGRADOURO',
      numero: c.numero?.trim() || 'S/N',
      ...(c.complemento ? { complemento: c.complemento } : {}),
      bairro: end.bairro || 'CENTRO',
      cidade: end.cidade,
      codigoIbge: end.codigo_ibge,
      uf: end.uf,
      cep: end.cep,
      ...(c.latitude !== undefined && c.longitude !== undefined
        ? { latitude: String(c.latitude), longitude: String(c.longitude) }
        : {}),
    };
  }

  private camposNativos(c: DadosCliente): Record<string, unknown> {
    const r: Record<string, unknown> = {};
    if (c.codvend !== undefined && c.codvend !== null) r.CODVEND = c.codvend;
    if (c.classificms !== undefined) r.CLASSIFICMS = c.classificms;
    if (c.observacoes !== undefined) r.OBSERVACOES = c.observacoes;
    return r;
  }

  /** Erro de validação do ERP vira 400 com a mensagem dele; o resto, 503. */
  private async gravar<T>(f: () => Promise<T>): Promise<T> {
    try {
      return await f();
    } catch (e) {
      if (e instanceof GatewayError) {
        this.logger.warn(`Gravação de cliente recusada: ${e.status} ${e.codigo} ${e.detalhe}`);
        if (e.status === 409) {
          throw new BadRequestException(e.detalhe ?? 'Cliente já cadastrado no ERP');
        }
        if (e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 403) {
          throw new BadRequestException(e.detalhe ?? e.message);
        }
        throw new ServiceUnavailableException('O ERP não respondeu; tente de novo.');
      }
      throw e;
    }
  }

  private async viaCep(cep: string): Promise<{
    logradouro?: string;
    bairro?: string;
    localidade?: string;
    uf?: string;
    ibge?: string;
    erro?: boolean | string;
  }> {
    let res: Response;
    try {
      res = await this.fetch(`${VIACEP}/${cep}/json/`, {
        signal: AbortSignal.timeout(TIMEOUT_CEP_MS),
        headers: { Accept: 'application/json' },
      });
    } catch {
      throw new ServiceUnavailableException('Consulta de CEP indisponível; tente de novo.');
    }
    if (res.status === 400) throw new BadRequestException('CEP inválido');
    if (!res.ok) throw new ServiceUnavailableException('Consulta de CEP indisponível; tente de novo.');
    const v = (await res.json()) as { erro?: boolean | string; ibge?: string };
    if (v?.erro === true || v?.erro === 'true' || !v?.ibge) {
      throw new NotFoundException('CEP não encontrado');
    }
    return v;
  }
}

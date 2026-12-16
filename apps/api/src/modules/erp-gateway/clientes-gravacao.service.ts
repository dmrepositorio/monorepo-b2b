import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { normalizar, semAcentoSql } from './clientes-erp.service';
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
const DATASET_SAVE = '/gateway/v1/mge/service.sbr?serviceName=DatasetSP.save&outputType=json';
const TIPOS_DE_RUA = /^(RUA|R\.?|AVENIDA|AV\.?|ALAMEDA|AL\.?|TRAVESSA|TV\.?|RODOVIA|ROD\.?|PRACA|ESTRADA|VIELA|QUADRA)\s+/;

/** "Rua 1" → ["Rua 1", "1"]: o ERP guarda o tipo separado do nome da rua. */
export function nomesDeRua(logradouro: string): string[] {
  const n = normalizar(logradouro);
  const sem = n.replace(TIPOS_DE_RUA, '');
  return sem && sem !== n ? [n, sem] : [n];
}
const TIMEOUT_CEP_MS = 8000;

/** "62999998888" → DDD 62 e o número; sem DDD, tudo no número. */
export function separarTelefone(digitos: string): { telefoneDdd?: string; telefoneNumero?: string } {
  const d = digitos.replace(/\D/g, '').replace(/^0+/, '');
  if (!d) return {};
  if (d.length >= 10) return { telefoneDdd: d.slice(0, 2), telefoneNumero: d.slice(2) };
  return { telefoneNumero: d };
}

/**
 * Gravação de clientes. Inclusão pelo `POST /v1/parceiros/clientes` (o
 * endereço vai por nome + IBGE e o ERP resolve as chaves); vendedor,
 * observações e toda alteração pelo DatasetSP.save, porque o POST ignora
 * esses campos e o PUT da API REST não funciona (testado no sandbox em
 * 16/12/2026). Exceção à regra "gravação só REST", aprovada pelo usuário.
 */
@Injectable()
export class ClientesGravacaoService {
  private readonly logger = new Logger(ClientesGravacaoService.name);

  /** Trocável nos testes. */
  fetch: typeof globalThis.fetch = (...a) => globalThis.fetch(...a);

  constructor(
    private readonly gateway: GatewayClient,
    private readonly lr: LoadRecordsService,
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

  /**
   * Inclui o cliente pelo POST da API REST e devolve o código. O POST ignora
   * vendedor e observações (nem no topo nem em `camposAdicionais`): eles vão
   * logo depois, pelo DatasetSP.save.
   */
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
      ...(c.classificms !== undefined ? { CLASSIFICMS: c.classificms } : {}),
    };
    const r = await this.gravar(() =>
      this.gateway.post<{ codigoCliente?: number | string }>('/v1/parceiros/clientes', body),
    );
    const codigo = Number(r?.codigoCliente ?? 0);
    if (!codigo) throw new BadRequestException('O ERP não devolveu o código do cliente criado');

    const extras = this.camposNativos(c);
    if (Object.keys(extras).length) {
      try {
        await this.salvar(codigo, extras);
      } catch (e) {
        this.logger.error(`Cliente ${codigo} criado sem vendedor/observações: ${(e as Error).message}`);
        throw new ServiceUnavailableException(
          `Cliente criado no ERP (código ${codigo}), mas o vendedor e a referência não foram gravados. Edite o cliente para tentar de novo.`,
        );
      }
    }
    return codigo;
  }

  /**
   * Altera o cliente pelo DatasetSP.save: o PUT da API REST recusa qualquer
   * alteração ("Código Mun. Domicílio Fiscal obrigatório"), e o save grava só
   * os campos enviados.
   */
  async alterar(codparc: number, c: DadosCliente): Promise<void> {
    const campos: Record<string, string | number> = {};
    if (c.nome !== undefined) campos.NOMEPARC = c.nome;
    if (c.razao !== undefined) campos.RAZAOSOCIAL = c.razao;
    if (c.email !== undefined) campos.EMAIL = c.email ?? '';
    if (c.telefone !== undefined) campos.TELEFONE = (c.telefone ?? '').replace(/\D/g, '');
    if (c.inscricao !== undefined) campos.IDENTINSCESTAD = c.inscricao;
    Object.assign(campos, this.camposNativos(c));

    if (c.cep !== undefined) {
      const chaves = await this.chaves(await this.endereco(c.cep));
      Object.assign(campos, chaves);
    }
    if (c.numero !== undefined) campos.NUMEND = c.numero?.trim() || 'S/N';
    if (c.complemento !== undefined) campos.COMPLEMENTO = c.complemento ?? '';
    const coordenadas =
      c.latitude !== undefined && c.longitude !== undefined
        ? { LATITUDE: String(c.latitude), LONGITUDE: String(c.longitude) }
        : null;
    if (Object.keys(campos).length === 0 && !coordenadas) {
      throw new BadRequestException('Nenhum campo para alterar');
    }

    if (Object.keys(campos).length) await this.salvar(codparc, campos);
    // Numa gravação junto com o endereço o ERP limpa as coordenadas: vão depois.
    if (coordenadas) await this.salvar(codparc, coordenadas);
  }

  /**
   * Chaves do ERP para o endereço de um CEP. Vindo de um cliente do ERP, já
   * estão no CEP; vindo do ViaCEP, procura cidade pelo IBGE e bairro e rua
   * pelo nome. O save não cria rua nem bairro.
   */
  async chaves(end: EnderecoCep): Promise<{ CEP: string; CODCID: number; CODBAI: number; CODEND: number }> {
    if (!end.codigo_ibge) throw new BadRequestException('CEP sem cidade conhecida: confira o CEP');
    const codcid =
      end.codcid ??
      (await this.codigoPor('Cidade', 'CODCID', 'this.CODMUNFIS = ?', [
        { valor: end.codigo_ibge, tipo: 'I' },
      ]));
    const codbai =
      end.codbai ?? (end.bairro ? await this.codigoPorNome('Bairro', 'CODBAI', 'NOMEBAI', [end.bairro]) : null);
    const codend =
      end.codend ??
      (end.logradouro
        ? await this.codigoPorNome('Endereco', 'CODEND', 'NOMEEND', nomesDeRua(end.logradouro))
        : null);
    const faltando = [
      !codcid && `cidade ${end.cidade ?? end.codigo_ibge}`,
      !codbai && `bairro ${end.bairro ?? '(o CEP não tem bairro)'}`,
      !codend && `rua ${end.logradouro ?? '(o CEP não tem rua)'}`,
    ].filter(Boolean);
    if (faltando.length) {
      throw new BadRequestException(
        `Endereço do CEP ${end.cep} sem cadastro no ERP: ${faltando.join(', ')}. Cadastre no Sankhya e tente de novo.`,
      );
    }
    return { CEP: end.cep, CODCID: codcid!, CODBAI: codbai!, CODEND: codend! };
  }

  private async codigoPor(
    entidade: string,
    chave: string,
    expressao: string,
    parametros: { valor: string; tipo: 'S' | 'I' }[],
  ): Promise<number | null> {
    const l = await this.lr.primeiro({ entidade, campos: chave, expressao, parametros, ordem: `this.${chave}` });
    const n = Number(l?.[chave] ?? 0);
    return n > 0 ? n : null;
  }

  private async codigoPorNome(entidade: string, chave: string, campo: string, nomes: string[]) {
    for (const nome of nomes) {
      const n = await this.codigoPor(entidade, chave, `${semAcentoSql(`this.${campo}`)} = ?`, [
        { valor: normalizar(nome), tipo: 'S' },
      ]);
      if (n) return n;
    }
    return null;
  }

  /** DatasetSP.save de campos do Parceiro: grava só os campos enviados. */
  async salvar(codparc: number, campos: Record<string, string | number>): Promise<void> {
    const nomes = Object.keys(campos);
    const values = Object.fromEntries(nomes.map((n, i) => [String(i + 1), String(campos[n])]));
    const r = await this.gravar(() =>
      this.gateway.post<{ status?: string; statusMessage?: string }>(DATASET_SAVE, {
        serviceName: 'DatasetSP.save',
        requestBody: {
          entityName: 'Parceiro',
          standAlone: false,
          fields: ['CODPARC', ...nomes],
          records: [{ pk: { CODPARC: String(codparc) }, values }],
        },
      }),
    );
    if (r?.status !== '1') {
      this.logger.warn(`DatasetSP.save recusado para ${codparc}: ${r?.statusMessage}`);
      throw new BadRequestException(r?.statusMessage || 'O ERP recusou a alteração');
    }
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

  private camposNativos(c: DadosCliente): Record<string, string | number> {
    const r: Record<string, string | number> = {};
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

import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ArquivoGateway, GatewayClient, GatewayError } from './gateway.client';
import { LoadRecordsService } from './load-records.service';

const FUSO = 'America/Sao_Paulo';
/** Teto de páginas de títulos (50 cada) de um cliente. */
const MAX_PAGINAS_TITULOS = 20;
/**
 * Impressão de boleto do ERP pela API Gateway (serviço legado). Exceção ao
 * "só REST" aprovada só para o PDF do boleto: `GET /v1/financeiros/{cod}/boletos`
 * falha em servidores onde o modelo do relatório não compila (JREvaluator).
 */
const SERVICO_BOLETO =
  '/gateway/v1/mge/service.sbr?serviceName=BoletoSP.buildPreVisualizacao&outputType=json';
const ARQUIVO_ERP = '/gateway/v1/mge/visualizadorArquivos.mge';
const MSG_BOLETO_FALHOU =
  'O ERP não conseguiu gerar o PDF do boleto agora. Use a linha digitável para pagar.';

/** Título a receber em aberto. Datas em AAAA-MM-DD. */
export type TituloAberto = {
  codigo: number;
  numero_nota: number | null;
  /** NUNOTA da nota de origem: liga o título à NF-e (DANFE). */
  nota_codigo: number | null;
  parcela: number | null;
  empresa: string | null;
  emissao: string | null;
  vencimento: string | null;
  valor: number;
  vencido: boolean;
  dias_atraso: number;
  linha_digitavel: string | null;
  codigo_barras: string | null;
  /** O ERP tem nosso número, linha digitável e código de barras: o PDF pode ser pedido. */
  boleto: boolean;
};

export type NotaCliente = {
  /** NUNOTA. */
  codigo: number;
  numero: number | null;
  serie: string | null;
  empresa: string | null;
  emissao: string | null;
  valor: number;
  operacao: string | null;
  vendedor: string | null;
  chave: string | null;
  /** NF-e autorizada (com chave e protocolo): o DANFE pode ser pedido. */
  danfe: boolean;
};

type ReceitaGw = {
  codigoFinanceiro: number;
  codigoParceiro?: number;
  numeroNota?: number | null;
  codigoNota?: number | null;
  numeroParcela?: number | null;
  nomeEmpresa?: string | null;
  dataNegociacao?: string | null;
  dataVencimento?: string | null;
  valorParcela?: number | null;
  boleto?: { codigoBarras?: string | null; nossoNumero?: string | null; linhaDigitavel?: string | null };
};

type RespostaBoletoSP = {
  status?: string;
  statusMessage?: string;
  responseBody?: { boleto?: { valor?: string } };
};

type NfeGw = {
  codigoNota: string | number;
  numeroNota?: string | number | null;
  serieNota?: string | null;
  nomeEmpresa?: string | null;
  dataNegociacao?: string | null;
  valorNota?: string | number | null;
  nomeTipoOperacao?: string | null;
  nomeVendedor?: string | null;
  chaveNFe?: string | null;
  numeroProtocoloNFe?: string | null;
};

/**
 * Financeiro e notas do cliente pela API Gateway REST:
 * `GET /v1/financeiros/receitas` (títulos reais em aberto), o PDF do boleto,
 * `GET /v1/vendas/nfe` e o DANFE. A posse do cliente é conferida antes, no
 * controller; aqui só se confere que o título ou a nota são dele.
 */
@Injectable()
export class FinanceiroClienteService {
  private readonly log = new Logger(FinanceiroClienteService.name);

  constructor(
    private readonly gateway: GatewayClient,
    private readonly lr: LoadRecordsService,
  ) {}

  /** Títulos a receber em aberto, do vencimento mais antigo ao mais novo. */
  async titulos(codparc: number) {
    this.exigirGateway();
    const titulos: TituloAberto[] = [];
    const hoje = hojeBrasilia();
    for (let page = 1; page <= MAX_PAGINAS_TITULOS; page++) {
      const { itens, temMais } = await this.gateway.listar<ReceitaGw>(
        '/v1/financeiros/receitas',
        'financeiros',
        {
          codigoParceiro: codparc,
          statusFinanceiro: 1, // aberto
          tipoFinanceiro: 1, // real (sem provisão de pedido)
          sort: 'dataVencimento,asc',
          page,
        },
      );
      // Filtro do lado de cá também: um parâmetro ignorado não pode mostrar título de outro cliente.
      titulos.push(...itens.filter((r) => Number(r.codigoParceiro) === codparc).map((r) => paraTitulo(r, hoje)));
      if (!temMais || !itens.length) break;
    }
    const soma = (ts: TituloAberto[]) => arredondar(ts.reduce((t, x) => t + x.valor, 0));
    return {
      titulos,
      quantidade: titulos.length,
      total_aberto: soma(titulos),
      total_vencido: soma(titulos.filter((t) => t.vencido)),
    };
  }

  /** PDF do boleto de um título em aberto do cliente. */
  async boleto(codparc: number, codigo: number): Promise<ArquivoGateway> {
    const { titulos } = await this.titulos(codparc);
    const titulo = titulos.find((t) => t.codigo === codigo);
    if (!titulo) throw new NotFoundException('Título em aberto não encontrado para este cliente.');
    if (!titulo.boleto) {
      throw new ConflictException('Este título não tem boleto registrado. Fale com o financeiro.');
    }
    try {
      return await this.gateway.baixar(`/v1/financeiros/${codigo}/boletos`);
    } catch (e) {
      if (!(e instanceof GatewayError)) throw e;
      this.log.warn(`Boleto ${codigo} pelo REST falhou (${e.status}); usando BoletoSP.`);
    }
    try {
      return await this.boletoLegado(codparc, codigo);
    } catch (e) {
      if (e instanceof GatewayError) {
        this.log.warn(`Boleto ${codigo} pelo BoletoSP falhou: ${e.message}`);
        throw new HttpException(MSG_BOLETO_FALHOU, HttpStatus.BAD_GATEWAY);
      }
      throw e;
    }
  }

  /**
   * Reimpressão do boleto já registrado (não gera nosso número novo):
   * `BoletoSP.buildPreVisualizacao` devolve a chave do arquivo e
   * `visualizadorArquivos.mge` entrega o PDF. Conta, banco, empresa e tipo de
   * título vêm do próprio título.
   */
  private async boletoLegado(codparc: number, codigo: number): Promise<ArquivoGateway> {
    const t = await this.lr.primeiro({
      entidade: 'Financeiro',
      campos: 'NUFIN,CODPARC,CODEMP,CODBCO,CODCTABCOINT,CODTIPTIT,NOSSONUM,RECDESP,DHBAIXA',
      expressao: 'this.NUFIN = ?',
      parametros: [{ valor: codigo, tipo: 'I' }],
      ordem: 'this.NUFIN',
    });
    if (!t || Number(t.CODPARC) !== codparc || t.RECDESP !== '1' || t.DHBAIXA) {
      throw new NotFoundException('Título em aberto não encontrado para este cliente.');
    }
    if (!t.NOSSONUM?.trim() || !t.CODCTABCOINT) {
      throw new ConflictException('Este título não tem boleto registrado. Fale com o financeiro.');
    }
    const conta = Number(t.CODCTABCOINT);
    const r = await this.gateway.consultar<RespostaBoletoSP>(SERVICO_BOLETO, {
      serviceName: 'BoletoSP.buildPreVisualizacao',
      requestBody: {
        configBoleto: {
          agrupamentoBoleto: '1',
          ordenacaoParceiro: 1,
          dupRenegociadas: false,
          gerarNumeroBoleto: false,
          reimprimir: true,
          tipoReimpressao: 'S',
          codigoConta: conta,
          codCtaBcoInt: conta,
          codBco: Number(t.CODBCO),
          codEmp: Number(t.CODEMP),
          alterarTipoTitulo: false,
          tipoTitulo: String(t.CODTIPTIT ?? ''),
          bcoIgualConta: false,
          empIgualConta: false,
          registraConta: false,
          boletoRapido: false,
          boletoVendaMais: false,
          telaImpressaoBoleto: true,
          boleto: { binicial: '', bfinal: '' },
          titulo: [{ $: codigo }],
        },
      },
    });
    const chave = r?.responseBody?.boleto?.valor;
    if (r?.status !== '1' || !chave || !/^boleto_[A-Za-z0-9]+$/.test(chave)) {
      const msg = r?.statusMessage ?? null;
      throw new GatewayError(200, 'BOLETO_SP', msg, `BoletoSP: ${msg ?? 'sem chave do arquivo'}`);
    }
    const arquivo = await this.gateway.baixar(
      `${ARQUIVO_ERP}?chaveArquivo=${encodeURIComponent(chave)}&forcarDownload=S`,
    );
    if (arquivo.conteudo.subarray(0, 5).toString('latin1') !== '%PDF-') {
      throw new GatewayError(200, 'BOLETO_SP', null, 'BoletoSP: o arquivo devolvido não é PDF');
    }
    return { conteudo: arquivo.conteudo, tipo: 'application/pdf', nome: `boleto-${codigo}.pdf` };
  }

  /** NF-e do cliente, 50 por página (`pagina` começa em 0), mais recentes primeiro. */
  async notas(codparc: number, pagina = 0) {
    this.exigirGateway();
    const { itens, temMais } = await this.gateway.listar<NfeGw>('/v1/vendas/nfe', 'nota', {
      codigoCliente: codparc,
      page: Math.max(0, Math.trunc(pagina)),
    });
    return { notas: itens.map(paraNota), pagina, tem_mais: temMais };
  }

  /** PDF do DANFE de uma NF-e do cliente. */
  async danfe(codparc: number, nunota: number): Promise<ArquivoGateway> {
    this.exigirGateway();
    const { itens } = await this.gateway.listar<NfeGw & { codigoCliente?: string | number }>(
      '/v1/vendas/nfe',
      'nota',
      { codigoCliente: codparc, codigoNota: nunota },
    );
    const nota = itens.find(
      (n) => Number(n.codigoNota) === nunota && Number(n.codigoCliente) === codparc,
    );
    if (!nota) throw new NotFoundException('Nota não encontrada para este cliente.');
    if (!paraNota(nota).danfe) {
      throw new ConflictException('Esta nota não é uma NF-e autorizada: não tem DANFE.');
    }
    try {
      return await this.gateway.baixar(`/v1/vendas/nfe/${nunota}/danfe`);
    } catch (e) {
      if (e instanceof GatewayError && e.status === 409) {
        throw new ConflictException('Esta nota não é uma NF-e autorizada: não tem DANFE.');
      }
      if (e instanceof GatewayError) {
        throw new HttpException('O ERP não conseguiu gerar o DANFE agora.', HttpStatus.BAD_GATEWAY);
      }
      throw e;
    }
  }

  private exigirGateway() {
    if (!this.gateway.configurado) {
      throw new ServiceUnavailableException(
        'Financeiro e notas precisam da API Gateway do Sankhya configurada.',
      );
    }
  }
}

function paraTitulo(r: ReceitaGw, hoje: string): TituloAberto {
  const vencimento = dataIso(r.dataVencimento);
  const vencido = !!vencimento && vencimento < hoje;
  const linha = r.boleto?.linhaDigitavel?.trim() || null;
  const barras = r.boleto?.codigoBarras?.trim() || null;
  return {
    codigo: Number(r.codigoFinanceiro),
    numero_nota: numero(r.numeroNota),
    nota_codigo: numero(r.codigoNota) || null,
    parcela: numero(r.numeroParcela),
    empresa: r.nomeEmpresa?.trim() || null,
    emissao: dataIso(r.dataNegociacao),
    vencimento,
    valor: Number(r.valorParcela) || 0,
    vencido,
    dias_atraso: vencido ? diasEntre(vencimento!, hoje) : 0,
    linha_digitavel: linha,
    codigo_barras: barras,
    boleto: !!(linha && barras && r.boleto?.nossoNumero?.trim()),
  };
}

function paraNota(n: NfeGw): NotaCliente {
  const chave = n.chaveNFe?.trim() || null;
  return {
    codigo: Number(n.codigoNota),
    numero: numero(n.numeroNota),
    serie: n.serieNota?.trim() || null,
    empresa: n.nomeEmpresa?.trim() || null,
    emissao: dataIso(n.dataNegociacao),
    valor: Number(n.valorNota) || 0,
    operacao: n.nomeTipoOperacao?.trim() || null,
    vendedor: n.nomeVendedor?.trim() || null,
    chave,
    danfe: !!chave && !!n.numeroProtocoloNFe?.toString().trim(),
  };
}

/** "2025-10-30 00:00:00" ou "30/06/2025" → "2025-10-30". */
export function dataIso(v: string | null | undefined): string | null {
  if (!v) return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const br = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(v);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  return null;
}

export function hojeBrasilia(agora = new Date()): string {
  // en-CA formata como AAAA-MM-DD.
  return agora.toLocaleDateString('en-CA', { timeZone: FUSO });
}

function diasEntre(de: string, ate: string): number {
  return Math.round((Date.parse(ate) - Date.parse(de)) / 86_400_000);
}

function numero(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function arredondar(n: number): number {
  return Math.round(n * 100) / 100;
}

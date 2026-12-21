import { BadRequestException, Injectable, Logger, Optional } from '@nestjs/common';
import { CatalogoErpService } from '../catalogo-erp/catalogo-erp.service';
import { MedidasProdutosService } from '../catalogo-erp/medidas-produtos.service';
import { empresaPadraoErp } from '../erp/erp-config.store';
import { ClientesEntregaService } from '../erp-gateway/clientes-entrega.service';
import { ComercialErpService } from '../erp-gateway/comercial-erp.service';
import { FreteErpService, FreteSimuladoErp } from '../erp-gateway/frete-erp.service';
import { ConectorId, CotacaoConector, NOME_CONECTOR, transportadoraDoServico } from './conectores-frete';
import { ConectoresFreteService } from './conectores-frete.service';
import { CONFIG_FRETE_PADRAO, ConfigConector, ConfigFrete, FreteConfigService } from './frete-config.service';
import { ItemFrete, VolumesPedido, volumesDoPedido } from './frete-volumes';
import { CODPARC_A_COMBINAR, CODPARC_RETIRADA } from './opcoes-especiais';
import { FreteProprio, fretesProprios, prazoDias } from './frete-proprio';
import { FreteRegrasService } from './frete-regras.service';
import {
  AvisoFrete,
  FreteTabela,
  Local,
  RotaFreteErp,
  freteDasTabelas,
  indiceRegioes,
  menorPorTransportadora,
  prazoTexto,
  rotasEscolhidas,
  trechosDaRota,
} from './calculo-frete';
import { FormulaNaoSuportada } from './formula-frete';
import { LicencaService } from '../../common/licenca/licenca.service';
import { RECURSOS } from '../../common/licenca/recursos.catalog';

/** Opção de entrega de `/carriers/opcoes` (formato do app; campos novos no fim). */
export type OpcaoFreteB2b = {
  codparc: number;
  nome: string;
  descricao: string | null;
  tipo: string | null;
  vlrfrete: number;
  cif_fob: string;
  minimo_cif: number;
  padrao: boolean;
  /** Tabela do ERP usada (TGFCFR.NUCFR); null no frete próprio. */
  nucfr: number | null;
  /** Prazo da rota: Tempo + Unidade de Tempo ("1 dia", "72 horas"). */
  prazo: string | null;
  /** A conta feita, por extenso (rota e valores). */
  calculo: string;
  /**
   * De onde veio: 'sankhya' (tabelas do ERP calculadas no B2B),
   * 'sankhya_erp' (simulador do próprio Sankhya) ou 'proprio' (regras do B2B).
   */
  origem: OrigemFrete;
  /** Regra do frete próprio usada (frete_regras.id). */
  regra_id?: number;
  /** Conector que cotou (Melhor Envio, SuperFrete) e o serviço. */
  conector?: ConectorId;
  servico?: string;
};

export type OrigemFrete = 'sankhya' | 'sankhya_erp' | 'proprio' | 'conector' | 'retirada' | 'a_combinar';

export { CODPARC_A_COMBINAR, CODPARC_RETIRADA } from './opcoes-especiais';

export type ResultadoConectorFrete = {
  id: ConectorId;
  /** CEP da empresa vendedora (cadastro da empresa no ERP), de onde sai o pacote. */
  cep_origem?: string | null;
  usado: boolean;
  erro: string | null;
  cotacoes: CotacaoConector[];
  opcoes: OpcaoFreteB2b[];
};

type OptsFrete = { codemp?: number; peso?: number; nunota?: number; itens?: ItemFrete[] };

/** Detalhe do cálculo para o simulador do painel. */
export type SimulacaoFrete = {
  config: ConfigFrete;
  destino: { codparc: number; codcid: number; coduf: number; cep: string | null } | null;
  sankhya_erp: { usado: boolean; ok: boolean; erro: string | null; opcoes: OpcaoFreteB2b[] } | null;
  sankhya: { usado: boolean; opcoes: OpcaoFreteB2b[]; avisos: string[] } | null;
  proprio: { usado: boolean; opcoes: OpcaoFreteB2b[] } | null;
  /** Peso e volumes tirados dos itens do carrinho (cadastro do ERP). */
  volumes: {
    peso: number;
    sem_peso: number[];
    produtos: number;
    /** Produtos sem peso bruto, com o peso estimado e de onde veio. */
    estimados: { codprod: number; fonte: 'liquido' | 'grupo' | 'padrao'; peso: number }[];
  } | null;
  conectores: ResultadoConectorFrete[];
  opcoes: OpcaoFreteB2b[];
};

export type ItemFreteOffline = {
  codcid: number;
  valor_de: number;
  valor_ate: number | null;
  frete: number;
};

const descreverRota = (r: RotaFreteErp) => {
  const dest = r.codparcdest
    ? `parceiro ${r.codparcdest}`
    : r.codciddest
      ? `cidade ${r.codciddest}`
      : r.codregdest
        ? `região ${r.codregdest}`
        : r.ufdest
          ? `UF ${r.ufdest}`
          : 'qualquer destino';
  const orig = r.codcidorig ? `cidade ${r.codcidorig}` : r.uforig ? `UF ${r.uforig}` : 'qualquer origem';
  return `tabela ${r.nucfr}, ${orig} → ${dest}`;
};

/**
 * Frete pelas "Tabelas para cálculo de frete" do Sankhya (TGFCFR/TGFRCF),
 * como a simulação de frete da Central de Vendas. O cadastro é feito no ERP;
 * o B2B só lê (FreteErpService) e calcula (calculo-frete.ts).
 */
@Injectable()
export class FreteService {
  private readonly log = new Logger(FreteService.name);

  constructor(
    private readonly entrega: ClientesEntregaService,
    private readonly erp: FreteErpService,
    @Optional() private readonly config?: FreteConfigService,
    @Optional() private readonly regras?: FreteRegrasService,
    @Optional() private readonly comercial?: ComercialErpService,
    @Optional() private readonly conectores?: ConectoresFreteService,
    @Optional() private readonly catalogo?: CatalogoErpService,
    @Optional() private readonly medidasProdutos?: MedidasProdutosService,
    @Optional() private readonly licenca?: LicencaService,
  ) {}

  /**
   * Opções de entrega do cliente para o total do carrinho, pela ordem da
   * configuração do painel (FreteConfigService):
   *
   * 1. Com o pedido no ERP (`nunota`) e a simulação ligada: o frete do
   *    simulador do próprio Sankhya, pela API Gateway.
   * 2. As tabelas de cálculo de frete do Sankhya, calculadas no B2B: uma
   *    opção por transportadora com rota, a de menor frete entre as tabelas
   *    dela. Origem: a cidade da empresa.
   * 3. O frete próprio do B2B: quando nada acima deu opção ('reserva') ou
   *    junto, para as transportadoras que faltaram ('sempre').
   *
   * Destino: a cidade escolhida (tem de ser da UF do cliente) ou a de
   * entrega/cadastro do cliente.
   */
  async opcoes(
    codparc: number,
    total: number,
    codcid?: number,
    opts: OptsFrete = {},
  ): Promise<OpcaoFreteB2b[]> {
    return (await this.calcular(codparc, total, codcid, opts)).opcoes;
  }

  /** Igual a {@link opcoes}, com o resultado de cada fonte (simulador do painel). */
  async calcular(
    codparc: number,
    total: number,
    codcid?: number,
    opts: OptsFrete = {},
  ): Promise<SimulacaoFrete> {
    const config = (await this.config?.ler()) ?? { ...CONFIG_FRETE_PADRAO };
    const res: SimulacaoFrete = {
      config,
      destino: null,
      sankhya_erp: null,
      sankhya: null,
      proprio: null,
      volumes: null,
      conectores: [],
      opcoes: [],
    };
    const local = await this.entrega.ufDoParceiro(codparc);
    if (codcid) {
      const cidades = local ? await this.entrega.cidadesDaUf(local.coduf) : [];
      if (!cidades.some((c) => Number(c.codcid) === codcid)) {
        throw new BadRequestException(
          `A entrega precisa ser em cidade de ${local?.uf ?? 'mesma UF do cliente'}.`,
        );
      }
    }
    if (!local) return res;

    const cadastro = await this.erp.destinoParceiro(codparc);
    const destino: Local = codcid
      ? { codparc, codcid, coduf: local.coduf }
      : cadastro
        ? { codparc, codcid: cadastro.codcid, coduf: cadastro.coduf }
        : { codparc, codcid: local.codcid, coduf: local.coduf };
    // Cidade escolhida diferente da do cadastro: o CEP do cadastro não vale.
    const cep = !codcid || codcid === cadastro?.codcid ? (cadastro?.cep ?? null) : null;
    res.destino = { ...destino, cep };
    const preferencial = cadastro?.codparctransp ?? null;
    const vlrnota = Number.isFinite(total) && total > 0 ? total : 0;
    // Conector só cota com o recurso liberado para a instância.
    const conectoresLiberados =
      !this.licenca || (await this.licenca.ligado(RECURSOS.FRETE_CONECTORES));
    const ativos = conectoresLiberados ? config.conectores.filter((c) => c.ativo) : [];
    // Itens do carrinho: peso para as fórmulas e volumes para os conectores.
    let vol: VolumesPedido | null = null;
    if (opts.itens?.length && this.catalogo && (ativos.length || !(opts.peso && opts.peso > 0))) {
      const codprods = [...new Set(opts.itens.map((i) => i.codprod))];
      const [medidas, unidades] = await Promise.all([
        // Espelho primeiro (sem chamada ao ERP no carrinho); o ERP só para o que faltar.
        this.medidasProdutos ? this.medidasProdutos.medidas(codprods) : this.catalogo.medidas(codprods),
        opts.itens.some((i) => i.codvol) ? this.catalogo.unidades(codprods) : Promise.resolve([]),
      ]);
      vol = volumesDoPedido(
        opts.itens,
        medidas,
        unidades,
        vlrnota,
        ativos[0]?.caixa ?? { altura: 10, largura: 15, comprimento: 20 },
        config.peso,
      );
      res.volumes = {
        peso: vol.peso,
        sem_peso: vol.semPeso,
        produtos: vol.volumes.length,
        estimados: vol.estimados,
      };
    }
    const peso = opts.peso && opts.peso > 0 ? opts.peso : (vol?.peso ?? 0);

    // 1. Simulador do Sankhya (pedido já no ERP, do mesmo cliente).
    if (config.simulacaoErp && opts.nunota) {
      const dono = await this.erp.parceiroDaNota(opts.nunota).catch(() => null);
      if (dono !== codparc) {
        res.sankhya_erp = {
          usado: false,
          ok: false,
          erro: `O pedido ${opts.nunota} não é do cliente ${codparc}.`,
          opcoes: [],
        };
      } else {
        const sim = await this.erp.simularNota(opts.nunota);
        const opcoes = sim.ok ? sim.fretes.map((f) => this.opcaoErp(f, preferencial)) : [];
        if (!sim.ok) {
          this.log.warn(`Frete: simulação do Sankhya do pedido ${opts.nunota} falhou: ${sim.erro}`);
        }
        res.sankhya_erp = { usado: opcoes.length > 0, ok: sim.ok, erro: sim.ok ? null : sim.erro, opcoes };
        if (opcoes.length) res.opcoes = opcoes;
      }
    }

    // 2. Tabelas do Sankhya calculadas no B2B.
    if (config.sankhya && !res.opcoes.length) {
      const origem = await this.erp.origemEmpresa(opts.codemp ?? empresaPadraoErp());
      if (origem) {
        const [dados, rotas] = await Promise.all([this.erp.cadastro(), this.erp.rotasPara(origem, destino)]);
        const avisos: AvisoFrete[] = [];
        const tabelas = freteDasTabelas(
          rotasEscolhidas(rotas, origem, destino, indiceRegioes(dados.cidadesRegiao)),
          { vlrnota, peso },
          avisos,
          config.rotaSemFormula,
        );
        this.avisar(avisos, `destino ${destino.codcid}`);
        // Transportadora inativa no ERP não aparece.
        const ativas = dados.transportadoras.filter((t) => t.ativo);
        const nomes = new Map(ativas.map((t) => [t.codparc, t.nome]));
        const nomesTabela = new Map(dados.tabelas.map((t) => [t.nucfr, t.descricao]));
        const opcoes = menorPorTransportadora(tabelas, ativas).map(({ codparc: transp, tabela }) =>
          this.opcao(transp, nomes.get(transp) ?? nomesTabela.get(tabela.nucfr) ?? '', tabela, preferencial),
        );
        res.sankhya = {
          usado: opcoes.length > 0,
          opcoes,
          avisos: avisos.map((a) => `Tabela ${a.nucfr} ignorada: ${a.motivo}`),
        };
        res.opcoes = opcoes;
      }
    }

    // 3. Frete próprio do B2B.
    const temSankhya = res.opcoes.length > 0;
    if (this.regras && (config.proprio === 'sempre' || (config.proprio === 'reserva' && !temSankhya))) {
      const calc = fretesProprios(await this.regras.ativas(), { codcid: destino.codcid, coduf: destino.coduf, cep }, {
        total: vlrnota,
        peso,
      });
      const ativas = this.comercial ? await this.comercial.transportadoras() : null;
      const nomes = ativas ? new Map(ativas.map((t) => [t.codparc, t.nomeparc])) : null;
      const jaTem = new Set(res.opcoes.map((o) => o.codparc));
      const opcoes = calc
        // Transportadora inativa no ERP (ou que deixou de ser) não aparece.
        .filter((f) => !nomes || nomes.has(f.regra.codparctransp))
        .filter((f) => !jaTem.has(f.regra.codparctransp))
        .map((f) => this.opcaoPropria(f, nomes?.get(f.regra.codparctransp) ?? '', preferencial));
      res.proprio = { usado: opcoes.length > 0, opcoes };
      res.opcoes = [...res.opcoes, ...opcoes].sort((a, b) => a.vlrfrete - b.vlrfrete || a.codparc - b.codparc);
    }

    // 4. Conectores (Melhor Envio, SuperFrete): pacotes, junto com o resto.
    if (ativos.length && this.conectores) {
      // Origem: o CEP da empresa vendedora no cadastro do ERP.
      const codemp = opts.codemp ?? empresaPadraoErp();
      const empresa = await this.erp.empresaOrigem(codemp).catch((e: Error) => {
        this.log.warn(`Frete: CEP da empresa ${codemp} não foi lido: ${e.message}`);
        return null;
      });
      const origemCep = empresa?.cep ?? null;
      const semOrigem = empresa
        ? `A empresa ${codemp} (${empresa.nome}) não tem CEP no cadastro do Sankhya.`
        : `A empresa ${codemp} não foi lida no Sankhya.`;
      const ativasErp = this.comercial ? await this.comercial.transportadoras() : null;
      const nomes = ativasErp ? new Map(ativasErp.map((t) => [t.codparc, t.nomeparc])) : null;
      res.conectores = await Promise.all(
        ativos.map((c) =>
          this.porConector(c, origemCep, semOrigem, cep, vol, peso, nomes, preferencial, config.peso.acrescimoEstimadoPct),
        ),
      );
      const jaTem = new Set(res.opcoes.map((o) => o.codparc));
      // Mesma transportadora em dois conectores: fica a mais barata.
      const melhores = new Map<number, OpcaoFreteB2b>();
      for (const o of res.conectores.flatMap((r) => r.opcoes)) {
        if (jaTem.has(o.codparc)) continue;
        const atual = melhores.get(o.codparc);
        if (!atual || o.vlrfrete < atual.vlrfrete) melhores.set(o.codparc, o);
      }
      for (const r of res.conectores) {
        r.usado = r.opcoes.some((o) => melhores.get(o.codparc) === o);
      }
      res.opcoes = [...res.opcoes, ...melhores.values()].sort(
        (a, b) => a.vlrfrete - b.vlrfrete || a.codparc - b.codparc,
      );
    }

    // 5. Sem transportadora: retirar no local e frete a combinar, no fim.
    const comTransporte = res.opcoes.length > 0;
    if (config.retirada.ativo) {
      res.opcoes.push(this.opcaoEspecial('retirada', config.retirada.descricao));
    }
    if (config.aCombinar.ativo && (config.aCombinar.quando === 'sempre' || !comTransporte)) {
      res.opcoes.push(this.opcaoEspecial('a_combinar', config.aCombinar.descricao));
    }
    return res;
  }

  /** Empresa vendedora e o CEP de origem dos conectores (painel). */
  async origemConectores(codemp: number = empresaPadraoErp()) {
    const e = await this.erp.empresaOrigem(codemp);
    return { codemp, nome: e?.nome ?? null, cep: e?.cep ?? null, encontrada: !!e };
  }

  private async porConector(
    c: ConfigConector,
    origemCep: string | null,
    semOrigem: string,
    cep: string | null,
    vol: VolumesPedido | null,
    peso: number,
    nomes: Map<number, string> | null,
    preferencial: number | null,
    acrescimoEstimado = 0,
  ): Promise<ResultadoConectorFrete> {
    const r: ResultadoConectorFrete = { id: c.id, cep_origem: origemCep, usado: false, erro: null, cotacoes: [], opcoes: [] };
    const nome = NOME_CONECTOR[c.id];
    if (!origemCep) r.erro = semOrigem;
    else if (!cep) r.erro = 'O cliente não tem CEP de entrega no cadastro.';
    else if (!vol) r.erro = 'O pedido não trouxe os itens (peso e medidas).';
    else if (vol.semPeso.length) r.erro = `Produto sem peso bruto no cadastro: ${vol.semPeso.join(', ')}.`;
    else if (!vol.volumes.length) r.erro = 'Nenhum item com peso.';
    else if (peso > c.pesoMax) r.erro = `Pedido de ${peso} kg passa do limite de ${c.pesoMax} kg.`;
    if (r.erro || !vol || !cep || !origemCep) return r;

    const cotado = await this.conectores!.cotar(c.id, {
      cepOrigem: origemCep,
      cepDestino: cep,
      volumes: vol.volumes,
      servicos: c.servicos,
    });
    if (!cotado.ok) {
      r.erro = cotado.erro;
      return r;
    }
    r.cotacoes = cotado.cotacoes;
    const porTransp = new Map<number, OpcaoFreteB2b>();
    for (const q of cotado.cotacoes) {
      if (q.valor == null) continue;
      const codparc = transportadoraDoServico(q.empresa, c.mapa, c.codparcPadrao);
      // Sem transportadora no ERP (ou inativa) o pedido não teria quem levar.
      if (!codparc || (nomes && !nomes.has(codparc))) continue;
      // Peso estimado: acréscimo de segurança, somado ao ajuste do conector.
      const extra = vol.estimados.length ? acrescimoEstimado : 0;
      const valor = Math.round(q.valor * (1 + (c.ajustePct + extra) / 100) * 100) / 100;
      const dias = q.prazo_dias != null ? q.prazo_dias + c.prazoExtra : null;
      const prazo = dias != null ? prazoDias(dias) : null;
      const opcao: OpcaoFreteB2b = {
        codparc,
        nome: (nomes?.get(codparc) ?? q.empresa).trim(),
        descricao: `${q.servico}${prazo ? ` · Prazo: ${prazo}` : ''}`,
        tipo: q.servico || null,
        vlrfrete: valor,
        cif_fob: 'F',
        minimo_cif: 0,
        padrao: preferencial === codparc,
        nucfr: null,
        prazo,
        calculo:
          `${nome}, ${q.servico}: ${q.valor}` +
          (c.ajustePct || extra
            ? ` ${c.ajustePct + extra > 0 ? '+' : '−'} ${Math.abs(c.ajustePct + extra)}%` +
              (extra ? ` (${extra}% por peso estimado)` : '') +
              ` = ${valor}`
            : '') +
          (c.prazoExtra ? `; prazo ${q.prazo_dias} + ${c.prazoExtra} dia(s)` : ''),
        origem: 'conector',
        conector: c.id,
        servico: q.servico,
      };
      const atual = porTransp.get(codparc);
      if (!atual || opcao.vlrfrete < atual.vlrfrete) porTransp.set(codparc, opcao);
    }
    r.opcoes = [...porTransp.values()];
    if (!r.opcoes.length && !r.erro) {
      r.erro = cotado.cotacoes.length
        ? 'Nenhum serviço com preço ligado a uma transportadora ativa do ERP.'
        : 'Nenhum serviço atende este envio.';
    }
    return r;
  }

  private opcaoEspecial(tipo: 'retirada' | 'a_combinar', descricao: string): OpcaoFreteB2b {
    const retirada = tipo === 'retirada';
    return {
      codparc: retirada ? CODPARC_RETIRADA : CODPARC_A_COMBINAR,
      nome: retirada ? 'Retirar no local' : 'Frete a combinar',
      descricao:
        descricao.trim() ||
        (retirada
          ? 'Você busca a mercadoria, sem custo de frete.'
          : 'O frete é combinado com a empresa antes da confirmação do pedido.'),
      tipo: null,
      vlrfrete: 0,
      // 'D' = por conta do destinatário (modFrete 4 na NF-e).
      cif_fob: retirada ? 'D' : 'A',
      minimo_cif: 0,
      padrao: false,
      nucfr: null,
      prazo: null,
      calculo: retirada ? 'retirada pelo cliente, sem frete' : 'frete a combinar, sem valor no pedido',
      origem: tipo,
    };
  }

  private opcaoErp(f: FreteSimuladoErp, preferencial: number | null): OpcaoFreteB2b {
    const prazo = prazoTexto(f.tempo, f.unidtempo);
    return {
      codparc: f.codparc,
      nome: f.nome,
      descricao: prazo ? `Prazo: ${prazo}` : null,
      tipo: null,
      vlrfrete: f.vlrfrete,
      cif_fob: 'F',
      minimo_cif: 0,
      padrao: preferencial === f.codparc,
      nucfr: f.nucfr,
      prazo,
      calculo: `simulador do Sankhya, tabela ${f.nucfr}: ${f.eventos
        .map((e) => `${e.descricao || `evento ${e.codevento}`} = ${e.valor}`)
        .join(' + ')}`,
      origem: 'sankhya_erp',
    };
  }

  private opcaoPropria(f: FreteProprio, nome: string, preferencial: number | null): OpcaoFreteB2b {
    const prazo = prazoDias(f.regra.prazo_dias);
    return {
      codparc: f.regra.codparctransp,
      nome: nome.trim(),
      descricao: f.regra.descricao?.trim() || (prazo ? `Prazo: ${prazo}` : null),
      tipo: f.regra.modalidade?.trim() || null,
      vlrfrete: f.valor,
      cif_fob: f.cif_fob,
      minimo_cif: f.minimo_cif,
      padrao: f.regra.padrao || preferencial === f.regra.codparctransp,
      nucfr: null,
      prazo,
      calculo: f.conta,
      origem: 'proprio',
      regra_id: f.regra.id,
    };
  }

  private opcao(codparc: number, nome: string, t: FreteTabela, preferencial: number | null): OpcaoFreteB2b {
    const principal = t.rotas.find((r) => r.rota.obrigatorio) ?? t.rotas[0];
    const prazo = prazoTexto(principal.rota.tempo, principal.rota.unidtempo);
    return {
      codparc,
      nome: nome.trim(),
      descricao: prazo ? `Prazo: ${prazo}` : null,
      tipo: null,
      vlrfrete: t.valor,
      // O valor da tabela é o frete que o cliente paga (FOB); o ERP não tem
      // regra de CIF por valor nestas tabelas.
      cif_fob: 'F',
      minimo_cif: 0,
      padrao: preferencial === codparc,
      nucfr: t.nucfr,
      prazo,
      calculo: t.rotas.map((r) => `${descreverRota(r.rota)}: ${r.conta}`).join(' + '),
      origem: 'sankhya',
    };
  }

  /**
   * Frete da carga offline do app (`GET /sync/frete`), no formato antigo
   * `{ minimo_nota, itens: [{ codcid, valor_de, valor_ate, frete }] }`,
   * derivado das mesmas rotas de `/carriers/opcoes` (origem: a cidade da
   * empresa padrão; destino: cada cidade que tem rota ou está numa região).
   *
   * - Por cidade fica uma tabela: a de menor frete na primeira faixa
   *   (valor_de = 0); empate, o menor NUCFR.
   * - Só entram os trechos de valor fixo: sem fórmula, o mínimo até o ponto
   *   em que o percentual passa dele; com fórmula, os ramos de `IF` por
   *   VLRNOTA com valor constante. O trecho em que o frete é percentual da
   *   nota não cabe no formato e fica de fora (o app pede `/carriers/opcoes`).
   * - Rotas de parceiro, de UF ou sem destino não entram: não dá para listar
   *   as cidades. `minimo_nota` é 0: as tabelas não têm mínimo de nota.
   */
  async faixasOffline(codemp: number = empresaPadraoErp()): Promise<{
    minimo_nota: number;
    itens: ItemFreteOffline[];
  }> {
    const origem = await this.erp.origemEmpresa(codemp);
    if (!origem) return { minimo_nota: 0, itens: [] };
    const [dados, rotas] = await Promise.all([this.erp.cadastro(), this.erp.rotas()]);
    const regioes = indiceRegioes(dados.cidadesRegiao);
    const comTransp = new Set(dados.transportadoras.filter((t) => t.ativo).map((t) => t.nucfr));

    const candidatas = rotas.filter((r) => comTransp.has(r.nucfr) && r.codparcdest === 0);
    const cidades = new Set<number>();
    for (const r of candidatas) if (r.codciddest) cidades.add(r.codciddest);
    for (const c of dados.cidadesRegiao) if (comTransp.has(c.nucfr)) cidades.add(c.codcid);
    const ufs = await this.erp.ufsDasCidades([...cidades]);

    const itens: ItemFreteOffline[] = [];
    const avisos: AvisoFrete[] = [];
    for (const codcid of [...cidades].sort((a, b) => a - b)) {
      const uf = ufs.get(codcid)?.uf;
      if (!uf) continue;
      const destino: Local = { codparc: 0, codcid, coduf: uf };
      // UF/sem destino valeriam para todas as cidades: aqui só as de cidade/região.
      const daCidade = candidatas.filter((r) => r.codciddest === codcid || r.codregdest !== 0);
      const escolhidas = rotasEscolhidas(daCidade, origem, destino, regioes);
      let melhor: { nucfr: number; trechos: ItemFreteOffline[] } | null = null;
      for (const [nucfr, lista] of escolhidas) {
        // Uma rota por tabela (há um evento só); com mais de um, a soma não é derivável.
        if (lista.length !== 1 || !lista[0].obrigatorio) continue;
        let trechos;
        try {
          trechos = trechosDaRota(lista[0]);
        } catch (e) {
          if (!(e instanceof FormulaNaoSuportada)) throw e;
          avisos.push({ nucfr, formula: lista[0].formula, motivo: e.message });
          continue;
        }
        const fixos = trechos
          .filter((t) => t.valor != null && t.valor > 0)
          .map((t) => ({ codcid, valor_de: t.de, valor_ate: t.ate, frete: t.valor! }));
        if (!fixos.length || fixos[0].valor_de !== 0) continue;
        if (
          !melhor ||
          fixos[0].frete < melhor.trechos[0].frete ||
          (fixos[0].frete === melhor.trechos[0].frete && nucfr < melhor.nucfr)
        ) {
          melhor = { nucfr, trechos: fixos };
        }
      }
      if (melhor) itens.push(...melhor.trechos);
    }
    this.avisar(avisos, 'carga offline');
    return { minimo_nota: 0, itens };
  }

  private avisar(avisos: AvisoFrete[], onde: string) {
    const vistos = new Set<string>();
    for (const a of avisos) {
      const k = `${a.nucfr}:${a.formula}`;
      if (vistos.has(k)) continue;
      vistos.add(k);
      this.log.warn(
        `Frete (${onde}): rota da tabela ${a.nucfr} ignorada, fórmula não suportada (${a.motivo}): ${a.formula}`,
      );
    }
  }

  /** Tela "Frete (Sankhya)": tabelas, transportadoras e rotas do ERP, só leitura. */
  async tabelasErp() {
    const [dados, rotas] = await Promise.all([this.erp.cadastro(), this.erp.rotas()]);
    const transp = new Map<number, { codparc: number; nome: string | null; ativo: boolean }[]>();
    for (const t of dados.transportadoras) {
      const l = transp.get(t.nucfr) ?? [];
      l.push({ codparc: t.codparc, nome: t.nome, ativo: t.ativo });
      transp.set(t.nucfr, l);
    }
    const porTabela = new Map<number, RotaFreteErp[]>();
    for (const r of rotas) {
      const l = porTabela.get(r.nucfr) ?? [];
      l.push(r);
      porTabela.set(r.nucfr, l);
    }
    const cidades = new Set<number>();
    for (const r of rotas) {
      if (r.codciddest) cidades.add(r.codciddest);
      if (r.codcidorig) cidades.add(r.codcidorig);
    }
    const nomesCid = await this.erp.ufsDasCidades([...cidades]);
    const cid = (c: number) => (c ? (nomesCid.get(c)?.nome ?? null) : null);

    return {
      tabelas: dados.tabelas.map((t) => ({
        nucfr: t.nucfr,
        descricao: t.descricao,
        observacao: t.observacao,
        transportadoras: transp.get(t.nucfr) ?? [],
        regioes: dados.regioes
          .filter((r) => r.nucfr === t.nucfr)
          .map((r) => ({
            codreg: r.codreg,
            nome: r.nome,
            cidades: dados.cidadesRegiao
              .filter((c) => c.nucfr === t.nucfr && c.codreg === r.codreg)
              .map((c) => c.codcid),
          })),
        rotas: (porTabela.get(t.nucfr) ?? []).map((r) => ({
          codevento: r.codevento,
          evento: r.descrevento,
          codcidorig: r.codcidorig || null,
          cidade_origem: cid(r.codcidorig),
          uforig: r.uforig || null,
          codciddest: r.codciddest || null,
          cidade_destino: cid(r.codciddest),
          ufdest: r.ufdest || null,
          codregdest: r.codregdest || null,
          codparcdest: r.codparcdest || null,
          obrigatorio: r.obrigatorio,
          valor: r.valor,
          percentual: r.percentual,
          vlrmin: r.vlrmin,
          formula: r.formula,
          prazo: prazoTexto(r.tempo, r.unidtempo),
          via: r.via,
        })),
      })),
    };
  }
}

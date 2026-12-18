import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { empresaPadraoErp } from '../erp/erp-config.store';
import { ClientesEntregaService } from '../erp-gateway/clientes-entrega.service';
import { FreteErpService } from '../erp-gateway/frete-erp.service';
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
  /** Tabela do ERP usada (TGFCFR.NUCFR). */
  nucfr: number;
  /** Prazo da rota: Tempo + Unidade de Tempo ("1 dia", "72 horas"). */
  prazo: string | null;
  /** A conta feita, por extenso (rota e valores). */
  calculo: string;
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
  ) {}

  /**
   * Opções de entrega do cliente para o total do carrinho: uma por
   * transportadora das tabelas do ERP que têm rota para o destino, com o
   * menor frete entre as tabelas dela. Destino: a cidade escolhida (tem de
   * ser da UF do cliente) ou a de entrega/cadastro do cliente. Origem: a
   * cidade da empresa.
   */
  async opcoes(
    codparc: number,
    total: number,
    codcid?: number,
    opts: { codemp?: number; peso?: number } = {},
  ): Promise<OpcaoFreteB2b[]> {
    const local = await this.entrega.ufDoParceiro(codparc);
    if (codcid) {
      const cidades = local ? await this.entrega.cidadesDaUf(local.coduf) : [];
      if (!cidades.some((c) => Number(c.codcid) === codcid)) {
        throw new BadRequestException(
          `A entrega precisa ser em cidade de ${local?.uf ?? 'mesma UF do cliente'}.`,
        );
      }
    }
    if (!local) return [];

    const cadastro = await this.erp.destinoParceiro(codparc);
    const destino: Local = codcid
      ? { codparc, codcid, coduf: local.coduf }
      : cadastro
        ? { codparc, codcid: cadastro.codcid, coduf: cadastro.coduf }
        : { codparc, codcid: local.codcid, coduf: local.coduf };
    const origem = await this.erp.origemEmpresa(opts.codemp ?? empresaPadraoErp());
    if (!origem) return [];

    const vlrnota = Number.isFinite(total) && total > 0 ? total : 0;
    const peso = opts.peso && opts.peso > 0 ? opts.peso : 0;
    const [dados, rotas] = await Promise.all([this.erp.cadastro(), this.erp.rotasPara(origem, destino)]);

    const avisos: AvisoFrete[] = [];
    const tabelas = freteDasTabelas(
      rotasEscolhidas(rotas, origem, destino, indiceRegioes(dados.cidadesRegiao)),
      { vlrnota, peso },
      avisos,
    );
    this.avisar(avisos, `destino ${destino.codcid}`);

    // Transportadora inativa no ERP não aparece.
    const ativas = dados.transportadoras.filter((t) => t.ativo);
    const nomes = new Map(ativas.map((t) => [t.codparc, t.nome]));
    const nomesTabela = new Map(dados.tabelas.map((t) => [t.nucfr, t.descricao]));

    return menorPorTransportadora(tabelas, ativas).map(({ codparc: transp, tabela }) =>
      this.opcao(transp, nomes.get(transp) ?? nomesTabela.get(tabela.nucfr) ?? '', tabela, cadastro?.codparctransp ?? null),
    );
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

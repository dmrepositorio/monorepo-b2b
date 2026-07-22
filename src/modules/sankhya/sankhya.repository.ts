import { Injectable } from '@nestjs/common';
import { SankhyaService, sqlInt, sqlString } from './sankhya.service';

export type Parceiro = {
  codparc: number;
  nomeparc: string | null;
  razaosocial: string | null;
  cgc_cpf: string | null;
  email: string | null;
  cep: string | null;
  tippessoa: string | null;
  ativo: string | null;
  cliente: string | null;
  fornecedor: string | null;
  codvend: number | null;
  codtab: number | null;
  codreg: number | null;
  codcid: number | null;
  codend: number | null;
  codbai: number | null;
  numend: number | null;
  complemento: string | null;
  telefone: string | null;
  identinscestad: string | null;
};

export type ErpVendorData = {
  codusu: number | null;
  nomeusu: string | null;
  nomeusucplt: string | null;
  email: string | null;
  codemp: number | null;
  nomefantasia: string | null;
  razaosocial: string | null;
  cgc: string | null;
  codcencus: number | null;
  codcencuspai: number | null;
  descrcencus: string | null;
};

export type Pedido = {
  nunota: number;
  numnota: number | null;
  dtneg: string | null;
  codparc: number | null;
  nomeparc: string | null;
  vlrnota: number | null;
  statusnota: string | null;
  pendente: string | null;
  codtipoper: number | null;
  codemp: number | null;
  codvend: number | null;
};

export type PedidoItem = {
  sequencia: number;
  codprod: number;
  descrprod: string | null;
  referencia: string | null;
  qtdneg: number | null;
  vlrunit: number | null;
  vlrtot: number | null;
  codvol: string | null;
};

export type ProdutoEstoque = {
  codprod: number;
  descrprod: string | null;
  referencia: string | null;
  codvol: string | null;
  disponivel: number;
};

export type TabelaPreco = {
  codtab: number;
  nutab: number;
  dtvigor: string | null;
  percentual: number | null;
};

export type ResumoCliente = {
  comprado_mes: number | null;
  pedidos_mes: number | null;
  pedidos_abertos: number | null;
  valor_aberto: number | null;
  limite_credito: number | null;
  ultima_compra: string | null;
};

export type MetaVendedor = {
  codvend: number;
  apelido: string | null;
  datamov: string | null;
  meta_mes: number | null;
  venda_mes: number | null;
  pedidos_faturar: number | null;
  devolucao_mes: number | null;
  meta_dia: number | null;
  venda_dia: number | null;
  dias_restantes: number | null;
  dt_atualizacao: string | null;
};

const PARCEIRO_FIELDS = [
  'codparc',
  'nomeparc',
  'razaosocial',
  'cgc_cpf',
  'email',
  'cep',
  'tippessoa',
  'ativo',
  'cliente',
  'fornecedor',
  'codvend',
  'codtab',
  'codreg',
  'codcid',
  'codend',
  'codbai',
  'numend',
  'complemento',
  'telefone',
  'identinscestad',
].join(', ');

/**
 * Consultas ao Sankhya usadas no cadastro e no login.
 *
 * As views `vw_js_app_*` da API antiga NÃO existem no Sankhya da Social
 * (confirmado: ORA-00942 em todas, `all_views` retorna zero). Por isso tudo
 * aqui usa tabela padrão: TGFPAR, TGFVEN, TSIUSU, TSIEMP, TSICUS.
 */
@Injectable()
export class SankhyaRepository {
  constructor(private readonly sankhya: SankhyaService) {}

  /**
   * Parceiro por CNPJ/CPF, para o cadastro. A coluna guarda só dígitos.
   *
   * Filtra `cliente = 'S'`: o TGFPAR também tem fornecedores, bancos e
   * transportadoras ativos, e sem esse filtro qualquer um deles conseguiria
   * abrir conta B2B (ex.: 00000000000191 = Banco do Brasil).
   */
  async findParceiroByDocumento(documento: string): Promise<Parceiro | null> {
    return this.sankhya.queryFirst<Parceiro>(
      `select ${PARCEIRO_FIELDS} from TGFPAR
        where trim(cgc_cpf) = ${sqlString(documento)}
          and ativo = 'S' and cliente = 'S'`,
    );
  }

  /** Parceiro por CODPARC — monta o `customer` devolvido no login B2B. */
  async findParceiroByCodparc(codparc: number): Promise<Parceiro | null> {
    return this.sankhya.queryFirst<Parceiro>(
      `select ${PARCEIRO_FIELDS} from TGFPAR
        where codparc = ${sqlInt(codparc)} and ativo = 'S'`,
    );
  }

  /**
   * Vendedor de atendimento quando o parceiro não tem CODVEND próprio.
   *
   * A API antiga escolhia a filial por proximidade de CEP e caía para
   * `codemp = 22`. Nenhum dos dois funciona aqui: a view VW_JS_APP_EMPRESA
   * não existe e não há CODEMP 22 no TSIEMP. Usamos o gerente ativo
   * (TIPVEND='G'), que é o fallback natural — a base tem exatamente um.
   */
  async findFallbackSeller(): Promise<{ codvend: number } | null> {
    return this.sankhya.queryFirst<{ codvend: number }>(
      `select codvend from TGFVEN
        where ativo = 'S' and tipvend in ('S', 'G')
        order by case tipvend when 'S' then 0 else 1 end, codvend`,
    );
  }

  /**
   * Busca de clientes, com a mesma regra da API antiga
   * (CustomerService::findByParameter):
   *
   *  - termo numérico  -> tenta CODPARC; se não achar, cai para CGC_CPF
   *  - termo textual   -> razão social contendo o termo
   *
   * Sempre `cliente = 'S'` e `ativo = 'S'`.
   */
  async searchParceiros(term: string, limit = 50): Promise<Parceiro[]> {
    const trimmed = term.trim();
    const digits = trimmed.replace(/\D/g, '');
    const fetch = `fetch first ${sqlInt(limit)} rows only`;

    if (/^\d+$/.test(trimmed)) {
      const porCodigo = await this.sankhya.query<Parceiro>(
        `select ${PARCEIRO_FIELDS} from TGFPAR
          where codparc = ${sqlInt(trimmed)}
            and cliente = 'S' and ativo = 'S'`,
      );
      if (porCodigo.length > 0) return porCodigo;

      return this.sankhya.query<Parceiro>(
        `select ${PARCEIRO_FIELDS} from TGFPAR
          where cgc_cpf like ${sqlString(`%${digits}`)}
            and cliente = 'S' and ativo = 'S'
          order by nomeparc ${fetch}`,
      );
    }

    return this.sankhya.query<Parceiro>(
      `select ${PARCEIRO_FIELDS} from TGFPAR
        where upper(razaosocial) like ${sqlString(`%${trimmed.toUpperCase()}%`)}
          and cliente = 'S' and ativo = 'S'
        order by nomeparc ${fetch}`,
    );
  }

  /** Clientes da carteira do vendedor. */
  async findParceirosBySeller(codvend: number, limit = 50): Promise<Parceiro[]> {
    return this.sankhya.query<Parceiro>(
      `select ${PARCEIRO_FIELDS} from TGFPAR
        where codvend = ${sqlInt(codvend)}
          and cliente = 'S' and ativo = 'S'
        order by nomeparc fetch first ${sqlInt(limit)} rows only`,
    );
  }

  /**
   * Resolve o CEP nas chaves de endereço do ERP.
   *
   * TSIEND/TSIBAI/TSICID não guardam CEP (a API antiga usava o serviço
   * PesquisaCepSP). Aqui o CEP é resolvido pelos parceiros já cadastrados no
   * mesmo CEP — cobre o caso comum e não depende de outro serviço do ERP.
   */
  async findAddressByCep(cep: string): Promise<{
    cep: string;
    codend: number;
    codbai: number;
    codcid: number;
    logradouro: string | null;
    bairro: string | null;
    cidade: string | null;
    uf: string | null;
  } | null> {
    const digits = cep.replace(/\D/g, '');

    // TSICID.UF guarda o CODUF; a sigla vem do TSIUFS.
    return this.sankhya.queryFirst(
      `select p.cep as cep, p.codend as codend, p.codbai as codbai,
              p.codcid as codcid, e.NOMEEND as logradouro, b.NOMEBAI as bairro,
              c.NOMECID as cidade, u.UF as uf
         from TGFPAR p
         left join TSIEND e on e.CODEND = p.codend
         left join TSIBAI b on b.CODBAI = p.codbai
         left join TSICID c on c.CODCID = p.codcid
         left join TSIUFS u on u.CODUF = c.UF
        where trim(p.cep) = ${sqlString(digits)}
          and p.codend > 0 and p.codbai > 0 and p.codcid > 0
        group by p.cep, p.codend, p.codbai, p.codcid,
                 e.NOMEEND, b.NOMEBAI, c.NOMECID, u.UF
        order by count(1) desc
        fetch first 1 rows only`,
    );
  }

  /**
   * Mesmos dados, resolvidos a partir do CODVEND.
   *
   * É o caminho da empresa: ela herda empresa/centro de custo do vendedor que
   * a atende, e esse vendedor normalmente não tem vínculo local (só os
   * vendedores que usam o app têm linha em user_integrations). Aqui o CODEMP
   * vem do próprio TGFVEN.
   */
  async findErpDataBySeller(codvend: number): Promise<ErpVendorData | null> {
    return this.sankhya.queryFirst<ErpVendorData>(
      `select u.CODUSU as codusu, u.NOMEUSU as nomeusu, u.NOMEUSUCPLT as nomeusucplt,
              u.EMAIL as email, e.CODEMP as codemp, e.NOMEFANTASIA as nomefantasia,
              e.RAZAOSOCIAL as razaosocial, e.CGC as cgc, c.CODCENCUS as codcencus,
              c.CODCENCUSPAI as codcencuspai, c.DESCRCENCUS as descrcencus
         from TGFVEN v
         left join TSIUSU u on u.CODUSU = v.CODUSU
         left join TSIEMP e on e.CODEMP = v.CODEMP
         left join TSICUS c on c.CODCENCUS = u.CODCENCUSPAD
        where v.CODVEND = ${sqlInt(codvend)}`,
    );
  }

  /**
   * Dados do vendedor no ERP: usuário, empresa e centro de custo.
   * O CODEMP vem do vínculo local — o TSIUSU da Social não o traz.
   */
  async findVendorErpData(
    nomeusu: string,
    codemp: number,
  ): Promise<ErpVendorData | null> {
    return this.sankhya.queryFirst<ErpVendorData>(
      `select u.CODUSU as codusu, u.NOMEUSU as nomeusu, u.NOMEUSUCPLT as nomeusucplt,
              u.EMAIL as email, e.CODEMP as codemp, e.NOMEFANTASIA as nomefantasia,
              e.RAZAOSOCIAL as razaosocial, e.CGC as cgc, c.CODCENCUS as codcencus,
              c.CODCENCUSPAI as codcencuspai, c.DESCRCENCUS as descrcencus
         from TSIUSU u
         left join TSIEMP e on e.CODEMP = ${sqlInt(codemp)}
         left join TSICUS c on c.CODCENCUS = u.CODCENCUSPAD
        where upper(u.NOMEUSU) = ${sqlString(nomeusu.toUpperCase())}`,
    );
  }

  /**
   * Pedidos do vendedor. TIPMOV='P' é o que o Sankhya chama de pedido;
   * 'V' já é venda faturada.
   */
  async findPedidosBySeller(codvend: number, limit = 50): Promise<Pedido[]> {
    return this.sankhya.query<Pedido>(
      `select c.NUNOTA as nunota, c.NUMNOTA as numnota,
              -- Formatado no banco: cru o Sankhya devolve "21072026 00:00:00",
              -- que o DateTime.parse do Dart não lê.
              to_char(c.DTNEG, 'YYYY-MM-DD') as dtneg,
              c.CODPARC as codparc, p.NOMEPARC as nomeparc,
              c.VLRNOTA as vlrnota, c.STATUSNOTA as statusnota,
              c.PENDENTE as pendente, c.CODTIPOPER as codtipoper,
              c.CODEMP as codemp, c.CODVEND as codvend
         from TGFCAB c
         left join TGFPAR p on p.CODPARC = c.CODPARC
        where c.CODVEND = ${sqlInt(codvend)} and c.TIPMOV = 'P'
        order by c.DTNEG desc, c.NUNOTA desc
        fetch first ${sqlInt(limit)} rows only`,
    );
  }

  /** Pedidos da empresa, para o B2B — o mesmo formato da lista do vendedor. */
  async findPedidosByCustomer(
    codparc: number,
    limit = 50,
  ): Promise<Pedido[]> {
    return this.sankhya.query<Pedido>(
      `select c.NUNOTA as nunota, c.NUMNOTA as numnota,
              to_char(c.DTNEG, 'YYYY-MM-DD') as dtneg,
              c.CODPARC as codparc, p.NOMEPARC as nomeparc,
              c.VLRNOTA as vlrnota, c.STATUSNOTA as statusnota,
              c.PENDENTE as pendente, c.CODTIPOPER as codtipoper,
              c.CODEMP as codemp, c.CODVEND as codvend
         from TGFCAB c
         left join TGFPAR p on p.CODPARC = c.CODPARC
        where c.CODPARC = ${sqlInt(codparc)} and c.TIPMOV = 'P'
        order by c.DTNEG desc, c.NUNOTA desc
        fetch first ${sqlInt(limit)} rows only`,
    );
  }

  /**
   * Números do painel da empresa.
   *
   * Uma consulta só: são quatro cards que saem do mesmo recorte de TGFCAB, e
   * quatro viagens ao ERP para montar uma tela é desperdício.
   */
  async findResumoCliente(codparc: number): Promise<ResumoCliente | null> {
    return this.sankhya.queryFirst<ResumoCliente>(
      `select
          (select nvl(sum(c.VLRNOTA), 0) from TGFCAB c
            where c.CODPARC = ${sqlInt(codparc)} and c.TIPMOV = 'P'
              and c.DTNEG >= trunc(SYSDATE, 'MM')) as comprado_mes,
          (select count(*) from TGFCAB c
            where c.CODPARC = ${sqlInt(codparc)} and c.TIPMOV = 'P'
              and c.DTNEG >= trunc(SYSDATE, 'MM')) as pedidos_mes,
          (select count(*) from TGFCAB c
            where c.CODPARC = ${sqlInt(codparc)} and c.TIPMOV = 'P'
              and c.STATUSNOTA = 'A') as pedidos_abertos,
          (select nvl(sum(c.VLRNOTA), 0) from TGFCAB c
            where c.CODPARC = ${sqlInt(codparc)} and c.TIPMOV = 'P'
              and c.STATUSNOTA = 'A') as valor_aberto,
          (select nvl(max(p.LIMCRED), 0) from TGFPAR p
            where p.CODPARC = ${sqlInt(codparc)}) as limite_credito,
          (select to_char(max(c.DTNEG), 'YYYY-MM-DD') from TGFCAB c
            where c.CODPARC = ${sqlInt(codparc)} and c.TIPMOV = 'P') as ultima_compra
       from dual`,
    );
  }

  async findPedidoByNunota(nunota: number): Promise<Pedido | null> {
    return this.sankhya.queryFirst<Pedido>(
      `select c.NUNOTA as nunota, c.NUMNOTA as numnota,
              -- Formatado no banco: cru o Sankhya devolve "21072026 00:00:00",
              -- que o DateTime.parse do Dart não lê.
              to_char(c.DTNEG, 'YYYY-MM-DD') as dtneg,
              c.CODPARC as codparc, p.NOMEPARC as nomeparc,
              c.VLRNOTA as vlrnota, c.STATUSNOTA as statusnota,
              c.PENDENTE as pendente, c.CODTIPOPER as codtipoper,
              c.CODEMP as codemp, c.CODVEND as codvend
         from TGFCAB c
         left join TGFPAR p on p.CODPARC = c.CODPARC
        where c.NUNOTA = ${sqlInt(nunota)} and c.TIPMOV = 'P'`,
    );
  }

  async findItensByNunota(nunota: number): Promise<PedidoItem[]> {
    return this.sankhya.query<PedidoItem>(
      `select i.SEQUENCIA as sequencia, i.CODPROD as codprod,
              pr.DESCRPROD as descrprod, pr.REFERENCIA as referencia,
              i.QTDNEG as qtdneg, i.VLRUNIT as vlrunit, i.VLRTOT as vlrtot,
              i.CODVOL as codvol
         from TGFITE i
         left join TGFPRO pr on pr.CODPROD = i.CODPROD
        where i.NUNOTA = ${sqlInt(nunota)}
        order by i.SEQUENCIA`,
    );
  }

  /**
   * Produtos da Social por código de fabricante.
   *
   * A REFERENCIA daqui é prefixo de marca + código (COFAP+GP30580), então o
   * casamento é por sufixo — mas exigindo prefixo alfabético. Sem isso o
   * código '27340' casa com a referência '127340', que é BALA PECCIN 400G.
   *
   * O saldo é por empresa e local, daí a soma filtrada por CODEMP.
   */
  async findProdutosByCodigosFabricante(
    codigos: string[],
    codemp: number,
  ): Promise<ProdutoEstoque[]> {
    if (codigos.length === 0) return [];

    const condicoes = codigos
      .map((codigo) => {
        const limpo = codigo.toUpperCase().replace(/[^A-Z0-9.-]/g, '');
        // Escapa, não curinga: '.' solto casa 'EXP.1.0' com 'LONAFLEXP1100'.
        const escapado = limpo.replace(/[.\-]/g, (c) => `\\${c}`);
        return `(trim(p.REFERENCIA) = ${sqlString(limpo)}
                 or regexp_like(trim(p.REFERENCIA), '^[A-Z]{2,8}${escapado}$'))`;
      })
      .join(' or ');

    return this.sankhya.query<ProdutoEstoque>(
      `select p.CODPROD as codprod, p.DESCRPROD as descrprod,
              p.REFERENCIA as referencia, p.CODVOL as codvol,
              nvl((select sum(e.ESTOQUE - nvl(e.RESERVADO, 0))
                     from TGFEST e
                    where e.CODPROD = p.CODPROD
                      and e.CODEMP = ${sqlInt(codemp)}), 0) as disponivel
         from TGFPRO p
        where p.ATIVO = 'S' and (${condicoes})`,
    );
  }

  /**
   * Mesma busca, mas para vários grupos de códigos numa varredura só.
   *
   * Uma consulta por peça custava caro: um Fiat Uno traz 20 peças, e cada
   * chamada varre os 202 mil produtos da TGFPRO com dezenas de `regexp_like`.
   * Medido: 71 segundos, com a tela parada. Aqui é uma varredura para todos os
   * códigos, e o `case` devolve a qual peça cada produto pertence.
   */
  async findProdutosPorGrupos(
    grupos: { chave: string; codigos: string[] }[],
    codemp: number,
  ): Promise<(ProdutoEstoque & { chave: string })[]> {
    const comCodigos = grupos.filter((g) => g.codigos.length > 0);
    if (comCodigos.length === 0) return [];

    // Sem regexp: `regexp_like` não usa índice e é caro por linha. Com 203
    // códigos contra 172 mil produtos ativos, a varredura levava 32 segundos.
    // As mesmas regras aqui viram comparação de sufixo — o `length` corta a
    // maioria das linhas antes de qualquer trabalho de string.
    const condicaoDe = (codigos: string[]) =>
      codigos
        .map((codigo) => {
          const limpo = codigo.toUpperCase().replace(/[^A-Z0-9.-]/g, '');
          const n = limpo.length;
          const ref = 'trim(p.REFERENCIA)';
          const prefixo = `substr(${ref}, 1, length(${ref}) - ${n})`;

          return `(${ref} = ${sqlString(limpo)}
                   or (length(${ref}) between ${n + 2} and ${n + 8}
                       and substr(${ref}, -${n}) = ${sqlString(limpo)}
                       -- Prefixo só de letras, como no '^[A-Z]{2,8}' de antes:
                       -- translate apaga as letras; sobrar algo reprova.
                       and translate(${prefixo},
                                     '#ABCDEFGHIJKLMNOPQRSTUVWXYZ', '#') is null))`;
        })
        .join(' or ');

    // O mesmo produto pode casar com duas peças; o `case` fica com a primeira.
    const chaves = comCodigos
      .map((g) => `when ${condicaoDe(g.codigos)} then ${sqlString(g.chave)}`)
      .join(' ');

    const qualquer = comCodigos
      .map((g) => `(${condicaoDe(g.codigos)})`)
      .join(' or ');

    return this.sankhya.query(
      `select p.CODPROD as codprod, p.DESCRPROD as descrprod,
              p.REFERENCIA as referencia, p.CODVOL as codvol,
              (case ${chaves} end) as chave,
              nvl((select sum(e.ESTOQUE - nvl(e.RESERVADO, 0))
                     from TGFEST e
                    where e.CODPROD = p.CODPROD
                      and e.CODEMP = ${sqlInt(codemp)}), 0) as disponivel
         from TGFPRO p
        where p.ATIVO = 'S' and (${qualquer})`,
    );
  }

  /** Nomes de logradouro/bairro/cidade a partir das chaves do parceiro. */
  async findAddressByKeys(
    codend: number,
    codbai: number,
    codcid: number,
  ): Promise<{
    logradouro: string | null;
    bairro: string | null;
    cidade: string | null;
    uf: string | null;
  } | null> {
    return this.sankhya.queryFirst(
      `select e.NOMEEND as logradouro, b.NOMEBAI as bairro,
              c.NOMECID as cidade, u.UF as uf
         from TSIEND e
         left join TSIBAI b on b.CODBAI = ${sqlInt(codbai)}
         left join TSICID c on c.CODCID = ${sqlInt(codcid)}
         left join TSIUFS u on u.CODUF = c.UF
        where e.CODEND = ${sqlInt(codend)}`,
    );
  }

  /**
   * Tabela de preço vigente. A antiga pegava todas as vigências e ficava
   * com a mais recente; aqui o corte é no banco.
   */
  async findTabelaPreco(codtab: number): Promise<TabelaPreco | null> {
    return this.sankhya.queryFirst<TabelaPreco>(
      `select CODTAB as codtab, NUTAB as nutab, DTVIGOR as dtvigor,
              PERCENTUAL as percentual
         from TGFTAB
        where CODTAB = ${sqlInt(codtab)}
        order by DTVIGOR desc`,
    );
  }

  /**
   * Negociações (formas de pagamento) para o seletor do pedido.
   *
   * Não devolve o cadastro inteiro: a TGFTPV tem 1.107 ativas, e um seletor
   * com mil linhas é inútil. Devolve as que já foram usadas, mais usadas
   * primeiro — quando `codvend` vem, as do próprio vendedor.
   */
  async findNegociacoes(
    codvend: number | null,
    limit: number,
  ): Promise<{ codtipvenda: number; descricao: string; usos: number }[]> {
    const doVendedor = codvend ? `and c.CODVEND = ${sqlInt(codvend)}` : '';

    return this.sankhya.query(
      `select t.CODTIPVENDA as codtipvenda,
              t.DESCRTIPVENDA as descricao,
              count(c.NUNOTA) as usos
         from TGFTPV t
         join TGFCAB c on c.CODTIPVENDA = t.CODTIPVENDA
        where t.ATIVO = 'S'
          and c.TIPMOV = 'P'
          -- Corta o histórico: sem isso a contagem varre 2,8 milhões de linhas.
          and c.DTNEG >= add_months(trunc(SYSDATE), -24)
          ${doVendedor}
        group by t.CODTIPVENDA, t.DESCRTIPVENDA
        order by count(c.NUNOTA) desc
        fetch first ${sqlInt(limit)} rows only`,
    );
  }

  /**
   * Unidade e local de estoque do produto, para montar o item do pedido.
   *
   * Os dois são por produto — os itens de um mesmo pedido real usam locais
   * diferentes — então não dá para fixar valor nem pedir ao app, que não tem
   * como conhecer esses códigos. O local escolhido é o de maior saldo.
   */
  async findDadosItem(
    codprod: number,
    codemp: number,
  ): Promise<{ codvol: string | null; codlocal: number | null } | null> {
    return this.sankhya.queryFirst(
      `select p.CODVOL as codvol,
              (select min(e.CODLOCAL) keep (dense_rank first
                        order by e.ESTOQUE - nvl(e.RESERVADO, 0) desc)
                 from TGFEST e
                where e.CODPROD = p.CODPROD
                  and e.CODEMP = ${sqlInt(codemp)}) as codlocal
         from TGFPRO p
        where p.CODPROD = ${sqlInt(codprod)}`,
    );
  }

  /**
   * Versão vigente da TOP. A PK da TGFTOP é (CODTIPOPER, DHALTER) e a 1000 tem
   * 38 versões — o pedido precisa apontar para a atual.
   *
   * Buscado em tempo de execução de propósito: cravar a data no código faria a
   * gravação quebrar calada no dia em que alguém editar a TOP no ERP.
   */
  async findTopVigente(
    codtipoper: number,
  ): Promise<{ dhalter: string; descroper: string } | null> {
    return this.sankhya.queryFirst(
      `select to_char(max(t.DHALTER), 'DD/MM/YYYY HH24:MI:SS') as dhalter,
              max(t.DESCROPER) keep (dense_rank last order by t.DHALTER) as descroper
         from TGFTOP t
        where t.CODTIPOPER = ${sqlInt(codtipoper)} and t.ATIVO = 'S'`,
    );
  }

  /**
   * Meta e realizado do mês, de AD_INFGERVENDIA (carga diária do ERP).
   *
   * Duas diferenças conscientes em relação ao painel do Sankhya:
   *
   * 1. O painel só aceita a carga de hoje ou de ontem (`TRUNC(SYSDATE)-1`).
   *    Qualquer atraso maior no job deixa o painel vazio. Aqui pego a última
   *    DATAMOV que existir e devolvo a data junto, para a tela avisar que o
   *    número está velho em vez de sumir.
   * 2. O painel resolve o vendedor por `FC_GETVENDEDOR_USULOGADO`, que depende
   *    da sessão do Sankhya. Aqui o CODVEND vem do login do app.
   *
   * META_MES é MAX e não SUM: a meta é do vendedor, repetida em cada linha de
   * empresa. Somar multiplicaria a meta pelo número de empresas.
   */
  async findMetaVendedor(codvend: number): Promise<MetaVendedor | null> {
    return this.sankhya.queryFirst<MetaVendedor>(
      `select v.CODVEND as codvend,
              max(v.APELIDO) as apelido,
              -- Formatado no banco: sem to_char o Sankhya devolve "31102025
              -- 00:00:00", que o DateTime.parse do Dart não lê.
              to_char(v.DATAMOV, 'YYYY-MM-DD') as datamov,
              max(v.META_MES) as meta_mes,
              sum(v.VENDA_MES) as venda_mes,
              sum(v.PEDIDOS_FATURAR) as pedidos_faturar,
              sum(v.DEVOLUCAO_MES) as devolucao_mes,
              round(sum(v.META_DIA), 2) as meta_dia,
              sum(v.VENDA_DIA) as venda_dia,
              max(v.DIAS_RESTANTES) as dias_restantes,
              to_char(max(v.DT_ATUALIZACAO), 'YYYY-MM-DD"T"HH24:MI:SS') as dt_atualizacao
         from AD_INFGERVENDIA v
        where v.CODVEND = ${sqlInt(codvend)}
          and v.DATAMOV = (select max(d.DATAMOV) from AD_INFGERVENDIA d
                            where d.CODVEND = ${sqlInt(codvend)})
        group by v.CODVEND, v.DATAMOV`,
    );
  }
}

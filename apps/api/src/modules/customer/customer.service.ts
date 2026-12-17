import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { SankhyaService } from '../sankhya/sankhya.service';
import { Parceiro, SankhyaRepository } from '../sankhya/sankhya.repository';
import { UserPayloadBuilder } from '../auth/user-payload.builder';
import { isCnpj, onlyDigits } from '../../common/utils/documento.util';
import { ClienteErp, ClientesErpService } from '../erp-gateway/clientes-erp.service';
import { ClientesEntregaService } from '../erp-gateway/clientes-entrega.service';
import { ClientesGravacaoService } from '../erp-gateway/clientes-gravacao.service';
import {
  CreateCustomerDto,
  CreateEnderecoEntregaDto,
  FiltroAtivo,
  ListCustomersDto,
  UpdateCustomerDto,
} from './dto/customer.dto';

@Injectable()
export class CustomerService {
  constructor(
    private readonly sankhya: SankhyaService,
    private readonly repo: SankhyaRepository,
    private readonly payload: UserPayloadBuilder,
    @Optional() private readonly clientesErp?: ClientesErpService,
    @Optional() private readonly gravacao?: ClientesGravacaoService,
    @Optional() private readonly entrega?: ClientesEntregaService,
  ) {}

  /**
   * Com a API Gateway configurada, as leituras de clientes vão por ela
   * (loadRecords); sem ela, pelo caminho antigo.
   */
  private gateway(): ClientesErpService | null {
    return this.clientesErp?.emUso() ? this.clientesErp : null;
  }

  /** Situação e endereços de entrega pela API Gateway, quando em uso. */
  private entregaGw(): ClientesEntregaService | null {
    return this.gateway() && this.entrega ? this.entrega : null;
  }

  /** Busca por código, CNPJ/CPF, razão social, nome fantasia ou cidade. */
  async search(
    term: string,
    codvend?: number | null,
    ativo?: FiltroAtivo,
    limit = 50,
    pagina = 1,
  ) {
    const gw = this.gateway();
    const parceiros = gw
      ? (await gw.listar({ term, codvend, ativo, pagina, limit })).items
      : await this.repo.searchParceiros(term, limit, codvend, ativo, pagina);

    if (parceiros.length === 0) {
      throw new NotFoundException('Cliente não encontrado');
    }

    return parceiros.map((p) => this.format(p));
  }

  /** Carteira do vendedor. */
  async findBySeller(
    codvend: number,
    limit?: number,
    ativo?: FiltroAtivo,
    pagina = 1,
    propria = false,
  ) {
    const gw = this.gateway();
    const parceiros = gw
      ? (
          await gw.listar({
            codvend,
            limit: limit ?? 50,
            ativo: ativo ?? 'S',
            pagina,
            propria,
          })
        ).items
      : await this.repo.findParceirosBySeller(codvend, limit, ativo, pagina, propria);
    return parceiros.map((p) => this.format(p));
  }

  /** Listagem e busca paginada da carteira, com total e filtros no ERP. */
  async list(query: ListCustomersDto, codvend?: number | null) {
    const limit = Math.min(Math.max(query.limit ?? 50, 1), 200);
    const pagina = Math.max(query.pagina ?? 1, 1);
    const gw = this.gateway();
    type Filtros = Parameters<SankhyaRepository['listarParceirosPaginado']>[0];
    const busca = gw
      ? (filtros: Filtros) => gw.listar(filtros)
      : async (filtros: Filtros) => ({
          ...(await this.repo.listarParceirosPaginado(filtros)),
          total_exato: true,
        });
    // Pela API Gateway o total só é exato na última página (o ERP não conta):
    // antes dela vem um a mais que o lido, o que abre a próxima página.
    const { items, total, total_exato } = await busca({
      codvend,
      term: query.search,
      ativo: query.ativo ?? 'todos',
      tipo: query.tipo,
      comEmail: query.com_email,
      ordem: query.ordem ?? 'az',
      pagina,
      limit,
    });

    return {
      items: items.map((p) => this.format(p)),
      total,
      total_exato,
      pagina,
      limit,
      total_paginas: Math.max(Math.ceil(total / limit), 1),
    };
  }

  /** Um cliente pelo código. */
  async findByCode(codparc: number) {
    const gw = this.gateway();
    if (gw) {
      const doErp = await gw.porCodigo(codparc);
      if (!doErp) throw new NotFoundException('Cliente não encontrado');
      return this.comEnderecoDoErp(doErp);
    }

    const parceiro = await this.repo.findParceiroByCodparc(codparc);

    if (!parceiro) {
      throw new NotFoundException('Cliente não encontrado');
    }

    return this.withAddressNames(parceiro);
  }

  /**
   * Situação, crédito e cidade do cliente, para o vendedor ver ao escolher.
   *
   * `bloqueado` é só aviso: situação diferente de NORMAL (inclusive vazia)
   * não impede o pedido de ir ao ERP.
   */
  async situacao(codparc: number) {
    const gw = this.entregaGw();
    if (gw) {
      // Gateway: situação dos campos nativos ATIVO e BLOQUEAR (sem AD_STATUSPARCEIRO).
      const d = await gw.situacao(codparc);
      return {
        codparc,
        situacao: d?.situacao ?? null,
        bloqueado: d?.situacao !== 'NORMAL',
        motivo: d?.motivo ?? null,
        credito: d?.credito ?? 0,
        cidade_uf: d?.cidade_uf ?? null,
      };
    }
    const dados = await this.repo.findSituacaoParceiro(codparc);
    const situacao = dados?.situacao?.trim() || null;
    return {
      codparc,
      situacao,
      bloqueado: situacao?.toUpperCase() !== 'NORMAL',
      credito: Number(dados?.credito ?? 0),
      cidade_uf: dados?.cidade_uf?.trim() || null,
    };
  }

  /**
   * Endereços para entregar o pedido, como no iFood: o oficial do cadastro
   * (`codcontato` nulo) e os salvos como contato no ERP.
   */
  async enderecosEntrega(codparc: number) {
    const parceiro = await this.findByCode(codparc);
    const gw = this.entregaGw();
    const salvos = gw ? await gw.enderecos(codparc) : await this.repo.findEnderecosEntrega(codparc);
    const e = parceiro.endereco as Record<string, any> | undefined;

    return [
      {
        codcontato: null,
        descricao: 'Endereço do cadastro',
        cep: e?.cep ?? null,
        logradouro: e?.logradouro ?? null,
        numero: e?.numend ?? null,
        complemento: e?.complemento ?? null,
        bairro: e?.bairro ?? null,
        codcid: Number(e?.codcid) || null,
        cidade: e?.cidade ?? null,
        uf: e?.uf ?? null,
      },
      ...salvos.map((s) => ({
        codcontato: Number(s.codcontato),
        descricao: s.descricao,
        cep: s.cep,
        logradouro: s.logradouro,
        numero: s.numero,
        complemento: s.complemento,
        bairro: s.bairro,
        codcid: Number(s.codcid),
        cidade: s.cidade,
        uf: s.uf,
      })),
    ];
  }

  /** Cidades da UF do parceiro: entrega em outra UF não pode (fiscal). */
  async cidadesEntrega(codparc: number) {
    const gw = this.entregaGw();
    const local = gw ? await gw.ufDoParceiro(codparc) : await this.repo.findUfDoParceiro(codparc);
    if (!local) throw new NotFoundException('Cliente sem cidade no cadastro');
    return {
      uf: local.uf,
      cidades: gw ? await gw.cidadesDaUf(local.coduf) : await this.repo.findCidadesDaUf(local.coduf),
    };
  }

  /** 400 se a cidade não é da UF do parceiro. */
  async exigirCidadeDaUf(codparc: number, codcid: number) {
    const { cidades, uf } = await this.cidadesEntrega(codparc);
    if (!cidades.some((c) => Number(c.codcid) === Number(codcid))) {
      throw new BadRequestException(`A entrega precisa ser em cidade de ${uf}, a UF do cliente.`);
    }
  }

  /**
   * Cadastra endereço de entrega no ERP: vira contato do parceiro (TGFCTT),
   * vale na hora e aparece nos próximos pedidos.
   *
   * Logradouro, bairro e cidade vêm do CEP (base do próprio Sankhya); só o
   * número e o complemento são digitados. Outra UF é recusada.
   */
  async criarEnderecoEntrega(codparc: number, dto: CreateEnderecoEntregaDto) {
    const gw = this.entregaGw();
    if (gw && this.gravacao) return this.criarEnderecoEntregaGateway(gw, this.gravacao, codparc, dto);

    const local = await this.repo.findUfDoParceiro(codparc);
    if (!local) throw new NotFoundException('Cliente sem cidade no cadastro');

    const complemento = complementoComQuadraLote(dto.quadra, dto.lote, dto.complemento);
    if (complemento.length > 30) {
      throw new BadRequestException(
        `Quadra, lote e complemento juntos passam de 30 caracteres ("${complemento}"). Encurte o complemento.`,
      );
    }

    const endereco = await this.findAddress(dto.cep);

    if (!endereco.codend || !endereco.codbai || !endereco.codcid || !endereco.logradouro) {
      throw new BadRequestException(
        'Este CEP não traz logradouro e bairro na base. Use o CEP da rua.',
      );
    }

    if (endereco.uf !== local.uf) {
      throw new BadRequestException(
        `Endereço em ${endereco.uf ?? 'outra UF'}: a entrega precisa ser em ${local.uf}, a UF do cliente.`,
      );
    }

    if (dto.codcid && Number(endereco.codcid) !== dto.codcid) {
      throw new BadRequestException(
        `Este CEP é de ${endereco.cidade}, não da cidade de entrega escolhida.`,
      );
    }

    const salvo = await this.sankhya.saveRecord('Contato', {
      CODPARC: codparc,
      NOMECONTATO: (dto.descricao?.trim() || `ENTREGA ${endereco.cidade ?? ''}`)
        .toUpperCase()
        .slice(0, 40),
      CEP: endereco.cep,
      CODEND: endereco.codend,
      NUMEND: dto.numero.trim(),
      COMPLEMENTO: complemento || null,
      CODBAI: endereco.codbai,
      CODCID: endereco.codcid,
      ATIVO: 'S',
      ...(await this.repo.documentoParaContato(codparc)),
    });

    const codcontato = Number(salvo.codcontato);
    const [novo] = await this.repo.findEnderecosEntrega(codparc, codcontato);
    return { ...novo, codcontato };
  }

  /**
   * {@link criarEnderecoEntrega} pela API Gateway: chaves do endereço pelo
   * CEP (cliente do ERP no CEP, ou ViaCEP + busca por IBGE e nome) e o
   * contato gravado pelo DatasetSP.save.
   */
  private async criarEnderecoEntregaGateway(
    gw: ClientesEntregaService,
    gravacao: ClientesGravacaoService,
    codparc: number,
    dto: CreateEnderecoEntregaDto,
  ) {
    const local = await gw.ufDoParceiro(codparc);
    if (!local) throw new NotFoundException('Cliente sem cidade no cadastro');

    const complemento = complementoComQuadraLote(dto.quadra, dto.lote, dto.complemento);
    if (complemento.length > 30) {
      throw new BadRequestException(
        `Quadra, lote e complemento juntos passam de 30 caracteres ("${complemento}"). Encurte o complemento.`,
      );
    }

    const endereco = await gravacao.endereco(dto.cep);
    if (!endereco.logradouro || !endereco.bairro) {
      throw new BadRequestException('Este CEP não traz logradouro e bairro na base. Use o CEP da rua.');
    }
    if (endereco.uf !== local.uf) {
      throw new BadRequestException(
        `Endereço em ${endereco.uf ?? 'outra UF'}: a entrega precisa ser em ${local.uf}, a UF do cliente.`,
      );
    }
    const chaves = await gravacao.chaves(endereco);
    if (dto.codcid && chaves.CODCID !== dto.codcid) {
      throw new BadRequestException(
        `Este CEP é de ${endereco.cidade}, não da cidade de entrega escolhida.`,
      );
    }

    const parceiro = await this.clientesErp!.porCodigo(codparc);
    const doc = onlyDigits(parceiro?.cgc_cpf ?? '');
    const documento: Record<string, string> = doc.length === 11 ? { CPF: doc } : { CNPJ: doc };
    if (parceiro?.identinscestad?.trim()) documento.INSCESTAD = parceiro.identinscestad.trim();

    const codcontato = await gw.incluirEndereco(codparc, {
      nome: (dto.descricao?.trim() || `ENTREGA ${endereco.cidade ?? ''}`).toUpperCase().slice(0, 40),
      cep: chaves.CEP,
      codend: chaves.CODEND,
      numero: dto.numero.trim(),
      complemento: complemento || null,
      codbai: chaves.CODBAI,
      codcid: chaves.CODCID,
      documento,
    });
    const [novo] = await gw.enderecos(codparc, codcontato);
    return { ...novo, codcontato };
  }

  /** Como {@link withAddressNames}, com os nomes lidos junto do cliente. */
  private comEnderecoDoErp(c: ClienteErp) {
    const base = this.format(c);
    return {
      ...base,
      endereco: {
        ...base.endereco,
        logradouro: c.logradouro,
        bairro: c.bairro,
        cidade: c.cidade,
        uf: c.uf,
        referencia: lerReferencia(c.observacoes),
      },
    };
  }

  /**
   * O format() devolve o endereço só por chave, que é o que o login precisa.
   * Na tela de detalhe isso não serve — aqui os nomes vão junto.
   */
  private async withAddressNames(parceiro: Parceiro) {
    const base = this.format(parceiro);
    const referencia = lerReferencia(
      await this.repo.findObservacoes(parceiro.codparc),
    );

    const nomes =
      parceiro.codend && parceiro.codbai && parceiro.codcid
        ? await this.repo.findAddressByKeys(
            parceiro.codend,
            parceiro.codbai,
            parceiro.codcid,
          )
        : null;

    return {
      ...base,
      endereco: { ...base.endereco, ...(nomes ?? {}), referencia },
    };
  }

  /**
   * Altera o cliente no ERP. Mesmo canal da inclusão (saveRecord), com `key`
   * — o que muda é só a presença do CODPARC.
   *
   * CGC_CPF e TIPPESSOA não entram: são identidade fiscal do parceiro.
   */
  async update(codparc: number, dto: UpdateCustomerDto) {
    const gw = this.gateway();
    if (gw && this.gravacao) return this.updateGateway(gw, this.gravacao, codparc, dto);
    const parceiro = await this.repo.findParceiroByCodparc(codparc);

    if (!parceiro) {
      throw new NotFoundException('Cliente não encontrado');
    }

    const fields: Record<string, string | number | null> = {};

    if (dto.name !== undefined) fields.NOMEPARC = dto.name;
    if (dto.corporate_name !== undefined) {
      fields.RAZAOSOCIAL = dto.corporate_name;
    }
    if (dto.email !== undefined) fields.EMAIL = dto.email;
    if (dto.phone !== undefined) fields.TELEFONE = onlyDigits(dto.phone);
    if (dto.address_number !== undefined) fields.NUMEND = dto.address_number;
    if (dto.complement !== undefined) fields.COMPLEMENTO = dto.complement;
    if (dto.reference !== undefined) {
      fields.OBSERVACOES = gravarReferencia(
        await this.repo.findObservacoes(codparc),
        dto.reference,
      );
    }

    // O endereço é por chave no ERP: trocar o CEP obriga a remapear as três.
    if (dto.postal_code !== undefined) {
      const endereco = await this.findAddress(dto.postal_code);
      fields.CEP = endereco.cep;
      fields.CODEND = endereco.codend;
      fields.CODBAI = endereco.codbai;
      fields.CODCID = endereco.codcid;
    }

    // As duas juntas ou nenhuma: meia coordenada faria o check-in comparar o
    // GPS com um ponto que não existe.
    if ((dto.latitude === undefined) !== (dto.longitude === undefined)) {
      throw new BadRequestException('Informe latitude e longitude juntas');
    }
    if (dto.latitude !== undefined && dto.longitude !== undefined) {
      fields.LATITUDE = String(dto.latitude);
      fields.LONGITUDE = String(dto.longitude);
    }

    if (Object.keys(fields).length === 0) {
      throw new BadRequestException('Nenhum campo para alterar');
    }

    await this.sankhya.saveRecord('Parceiro', fields, { CODPARC: codparc });

    const atualizado = await this.repo.findParceiroByCodparc(codparc);
    return this.withAddressNames(atualizado ?? parceiro);
  }

  /**
   * Resolve o CEP nas chaves de endereço do ERP.
   *
   * Duas fontes, nesta ordem:
   *
   *  1. os clientes que já moram nesse CEP — dá o logradouro real em uso;
   *  2. o PesquisaCepSP, base de CEP do próprio Sankhya.
   *
   * Nenhuma cobre tudo: a primeira só enxerga CEP com cliente cadastrado, e a
   * segunda devolve "SEM ENDERECO" em CEP de cidade inteira. Daí as duas.
   */
  async findAddress(cep: string) {
    const digits = onlyDigits(cep);

    if (digits.length !== 8) {
      throw new BadRequestException('CEP deve ter 8 dígitos');
    }

    if (this.gateway() && this.gravacao) {
      const { codigo_ibge: _ibge, ...endereco } = await this.gravacao.endereco(digits);
      return endereco;
    }

    const address = await this.repo.findAddressByCep(digits);
    if (address) return address;

    const encontrados = await this.sankhya.lookupCep(digits);

    if (encontrados.length === 0) {
      throw new NotFoundException('CEP não encontrado');
    }

    // Com mais de um logradouro no mesmo CEP, o que tem endereço vale mais.
    const escolhido =
      encontrados.find((e) => e.codend > 0) ?? encontrados[0];

    // Os nomes vêm das tabelas, não do texto do serviço: assim a tela mostra
    // exatamente o que vai ser gravado.
    const nomes = await this.repo.findAddressByKeys(
      escolhido.codend,
      escolhido.codbai,
      escolhido.codcid,
    );

    return {
      cep: digits,
      codend: escolhido.codend,
      codbai: escolhido.codbai,
      codcid: escolhido.codcid,
      logradouro: nomes?.logradouro ?? escolhido.logradouro,
      bairro: nomes?.bairro ?? escolhido.bairro,
      cidade: nomes?.cidade ?? escolhido.cidade,
      uf: nomes?.uf ?? null,
    };
  }

  /**
   * Cria o parceiro no ERP.
   *
   * Escreve pelo saveRecord porque o TGFPAR tem 23 triggers e o CODPARC não
   * tem sequence — a numeração é do Sankhya.
   *
   * As colunas AD_ que a API antiga preenchia (AD_PRODUDORRURAL, AD_GARANTIA,
   * AD_ORIGEMAPP) não existem nesta base e por isso não são enviadas.
   */
  async create(dto: CreateCustomerDto) {
    const documento = onlyDigits(dto.document);

    if (dto.person_type === 'J' && !isCnpj(documento)) {
      throw new BadRequestException({ document: ['CNPJ inválido'] });
    }

    if (documento.length !== (dto.person_type === 'J' ? 14 : 11)) {
      throw new BadRequestException({
        document: [
          dto.person_type === 'J'
            ? 'CNPJ deve ter 14 dígitos'
            : 'CPF deve ter 11 dígitos',
        ],
      });
    }

    const gw = this.gateway();
    if (gw && this.gravacao) return this.createGateway(gw, this.gravacao, dto, documento);

    const existente = await this.repo.findParceiroByDocumento(documento);

    if (existente) {
      throw new BadRequestException(
        `Cliente já cadastrado (código ${existente.codparc})`,
      );
    }

    // O gatilho do TGFPAR recusa vendedor inativo com um ORA-20101 cru.
    if (dto.seller_id && !(await this.repo.vendedorAtivo(dto.seller_id))) {
      throw new BadRequestException(
        `O vendedor ${dto.seller_id} está inativo ou não existe no ERP, e o cliente entra na carteira dele. Peça para ativar o vendedor no ERP.`,
      );
    }

    const endereco = await this.findAddress(dto.postal_code);
    const { inscricao, classificms } = this.inscricaoEstadual(
      dto.state_registration,
    );

    const saved = await this.sankhya.saveRecord('Parceiro', {
      NOMEPARC: dto.name,
      RAZAOSOCIAL: dto.corporate_name ?? dto.name,
      CGC_CPF: documento,
      TIPPESSOA: dto.person_type,
      EMAIL: dto.email ?? null,
      TELEFONE: dto.phone ? onlyDigits(dto.phone) : null,
      CLIENTE: 'S',
      FORNECEDOR: 'N',
      ATIVO: 'S',
      IDENTINSCESTAD: inscricao,
      CLASSIFICMS: classificms,
      CEP: endereco.cep,
      CODEND: endereco.codend,
      CODBAI: endereco.codbai,
      CODCID: endereco.codcid,
      NUMEND: dto.address_number ?? null,
      COMPLEMENTO: dto.complement ?? null,
      OBSERVACOES: gravarReferencia(null, dto.reference) || null,
      CODVEND: dto.seller_id ?? null,
    });

    const codparc = Number(saved.codparc ?? 0);

    if (!codparc) {
      throw new BadRequestException(
        'O ERP não retornou o código do parceiro criado',
      );
    }

    const criado = await this.repo.findParceiroByCodparc(codparc);
    return criado ? this.format(criado) : { codparc };
  }

  /** {@link create}: POST da API REST, depois vendedor e referência pelo DatasetSP.save. */
  private async createGateway(
    gw: ClientesErpService,
    gravacao: ClientesGravacaoService,
    dto: CreateCustomerDto,
    documento: string,
  ) {
    const existente = await gw.porDocumento(documento);
    if (existente) {
      throw new BadRequestException(`Cliente já cadastrado (código ${existente.codparc})`);
    }
    if (dto.seller_id && !(await gw.vendedorAtivo(dto.seller_id))) {
      throw new BadRequestException(
        `O vendedor ${dto.seller_id} está inativo ou não existe no ERP, e o cliente entra na carteira dele. Peça para ativar o vendedor no ERP.`,
      );
    }
    const { inscricao, classificms } = this.inscricaoEstadual(dto.state_registration);
    const referencia = gravarReferencia(null, dto.reference);
    const codparc = await gravacao.incluir({
      nome: dto.name,
      razao: dto.corporate_name ?? dto.name,
      documento,
      tipo: dto.person_type as 'F' | 'J',
      inscricao,
      classificms,
      email: dto.email ?? null,
      telefone: dto.phone ? onlyDigits(dto.phone) : null,
      cep: dto.postal_code,
      numero: dto.address_number ?? null,
      complemento: dto.complement ?? null,
      ...(referencia ? { observacoes: referencia } : {}),
      codvend: dto.seller_id ?? null,
    });
    const criado = await gw.porCodigo(codparc);
    return criado ? this.format(criado) : { codparc };
  }

  /** {@link update} pelo DatasetSP.save (o PUT da API REST não funciona). */
  private async updateGateway(
    gw: ClientesErpService,
    gravacao: ClientesGravacaoService,
    codparc: number,
    dto: UpdateCustomerDto,
  ) {
    const atual = await gw.porCodigo(codparc);
    if (!atual) throw new NotFoundException('Cliente não encontrado');

    if ((dto.latitude === undefined) !== (dto.longitude === undefined)) {
      throw new BadRequestException('Informe latitude e longitude juntas');
    }
    if (dto.postal_code !== undefined && onlyDigits(dto.postal_code).length !== 8) {
      throw new BadRequestException('CEP deve ter 8 dígitos');
    }

    await gravacao.alterar(codparc, {
      nome: dto.name,
      razao: dto.corporate_name,
      email: dto.email,
      telefone: dto.phone !== undefined ? onlyDigits(dto.phone) : undefined,
      cep: dto.postal_code !== undefined ? onlyDigits(dto.postal_code) : undefined,
      numero: dto.address_number,
      complemento: dto.complement,
      observacoes:
        dto.reference !== undefined
          ? gravarReferencia(atual.observacoes, dto.reference)
          : undefined,
      latitude: dto.latitude,
      longitude: dto.longitude,
    });

    const atualizado = await gw.porCodigo(codparc);
    return this.comEnderecoDoErp(atualizado ?? atual);
  }

  /**
   * Inscrição estadual e a classificação de ICMS que anda com ela.
   *
   * Sem IE o gravador do Sankhya recusa ("Insc. Estadual, deve ser
   * informada"); quem não tem entra como ISENTO, que é texto literal no ERP.
   *
   * O CLASSIFICMS acompanha porque é assim que a base está: ISENTO anda com
   * 'C' (7612 clientes) e IE numérica com 'R' (15776). O par 'C' + número
   * aparece em 47 de 31839 — não é o caminho normal.
   */
  private inscricaoEstadual(valor?: string) {
    const limpo = (valor ?? '').trim().toUpperCase();

    if (!limpo || limpo === 'ISENTO') {
      return { inscricao: 'ISENTO', classificms: 'C' };
    }

    return { inscricao: limpo, classificms: 'R' };
  }

  /** Mesmo shape que o app já consome no login (CustomerModel). */
  private format(parceiro: Parceiro) {
    return this.payload.formatCustomer(parceiro);
  }
}

/**
 * O TGFPAR não tem coluna de ponto de referência: ele fica numa linha
 * marcada do OBSERVACOES, sem apagar o que o pessoal do ERP já escreveu ali.
 */
const ROTULO_REFERENCIA = 'Ponto de referência: ';

function lerReferencia(observacoes: string | null): string | null {
  const linha = (observacoes ?? '')
    .split(/\r?\n/)
    .find((l) => l.startsWith(ROTULO_REFERENCIA));
  return linha ? linha.slice(ROTULO_REFERENCIA.length).trim() || null : null;
}

function gravarReferencia(
  observacoes: string | null,
  referencia: string | undefined,
): string {
  const outras = (observacoes ?? '')
    .split(/\r?\n/)
    .filter((l) => !l.startsWith(ROTULO_REFERENCIA));
  const ref = referencia?.trim();
  const linhas = ref ? [`${ROTULO_REFERENCIA}${ref}`, ...outras] : outras;
  // Vazio e não null: o saveRecord pula null, e aí a referência não sairia.
  return linhas.join('\n').trim().slice(0, 4000);
}

/** "QD 20 LT 05 SALA 2": quadra e lote na frente do complemento, em maiúsculas. */
function complementoComQuadraLote(quadra?: string, lote?: string, resto?: string): string {
  return [
    quadra?.trim() ? `QD ${quadra.trim()}` : '',
    lote?.trim() ? `LT ${lote.trim()}` : '',
    resto?.trim() ?? '',
  ]
    .filter(Boolean)
    .join(' ')
    .toUpperCase();
}

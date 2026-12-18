import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Parceiro } from '../sankhya/sankhya.repository';
import { UserPayloadBuilder } from '../auth/user-payload.builder';
import { isCnpj, onlyDigits } from '../../common/utils/documento.util';
import {
  ClienteErp,
  ClientesErpService,
  FiltroClientes,
} from '../erp-gateway/clientes-erp.service';
import { ClientesEntregaService } from '../erp-gateway/clientes-entrega.service';
import { ClientesGravacaoService } from '../erp-gateway/clientes-gravacao.service';
import {
  CreateCustomerDto,
  CreateEnderecoEntregaDto,
  FiltroAtivo,
  ListCustomersDto,
  UpdateCustomerDto,
} from './dto/customer.dto';

/**
 * Clientes no ERP, só pela API Gateway: leituras pelo loadRecords
 * ({@link ClientesErpService}), situação e endereços de entrega pelo
 * {@link ClientesEntregaService}, inclusão pelo REST e alterações pelo
 * DatasetSP.save ({@link ClientesGravacaoService}).
 */
@Injectable()
export class CustomerService {
  constructor(
    private readonly payload: UserPayloadBuilder,
    private readonly clientesErp: ClientesErpService,
    private readonly gravacao: ClientesGravacaoService,
    private readonly entrega: ClientesEntregaService,
  ) {}

  /** Busca por código, CNPJ/CPF, razão social, nome fantasia ou cidade. */
  async search(
    term: string,
    codvend?: number | null,
    ativo?: FiltroAtivo,
    limit = 50,
    pagina = 1,
  ) {
    const { items: parceiros } = await this.clientesErp.listar({
      term,
      codvend,
      ativo,
      pagina,
      limit,
    });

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
    const { items: parceiros } = await this.clientesErp.listar({
      codvend,
      limit: limit ?? 50,
      ativo: ativo ?? 'S',
      pagina,
      propria,
    });
    return parceiros.map((p) => this.format(p));
  }

  /** Listagem e busca paginada da carteira, com total e filtros no ERP. */
  async list(query: ListCustomersDto, codvend?: number | null) {
    const limit = Math.min(Math.max(query.limit ?? 50, 1), 200);
    const pagina = Math.max(query.pagina ?? 1, 1);
    // O total só é exato na última página (o ERP não conta): antes dela vem
    // um a mais que o lido, o que abre a próxima página.
    const filtros: FiltroClientes = {
      codvend,
      term: query.search,
      ativo: query.ativo ?? 'todos',
      tipo: query.tipo,
      comEmail: query.com_email,
      ordem: query.ordem ?? 'az',
      pagina,
      limit,
    };
    const { items, total, total_exato } = await this.clientesErp.listar(filtros);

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
    const doErp = await this.clientesErp.porCodigo(codparc);
    if (!doErp) throw new NotFoundException('Cliente não encontrado');
    return this.comEnderecoDoErp(doErp);
  }

  /**
   * Situação, crédito e cidade do cliente, para o vendedor ver ao escolher.
   *
   * `bloqueado` é só aviso: situação diferente de NORMAL (inclusive vazia)
   * não impede o pedido de ir ao ERP.
   */
  async situacao(codparc: number) {
    // Situação dos campos nativos ATIVO e BLOQUEAR (sem AD_STATUSPARCEIRO).
    const d = await this.entrega.situacao(codparc);
    return {
      codparc,
      situacao: d?.situacao ?? null,
      bloqueado: d?.situacao !== 'NORMAL',
      motivo: d?.motivo ?? null,
      credito: d?.credito ?? 0,
      cidade_uf: d?.cidade_uf ?? null,
    };
  }

  /**
   * Endereços para entregar o pedido, como no iFood: o oficial do cadastro
   * (`codcontato` nulo) e os salvos como contato no ERP.
   */
  async enderecosEntrega(codparc: number) {
    const parceiro = await this.findByCode(codparc);
    const salvos = await this.entrega.enderecos(codparc);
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
    const local = await this.entrega.ufDoParceiro(codparc);
    if (!local) throw new NotFoundException('Cliente sem cidade no cadastro');
    return { uf: local.uf, cidades: await this.entrega.cidadesDaUf(local.coduf) };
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
   * Logradouro, bairro e cidade vêm do CEP (cliente do ERP no mesmo CEP, ou
   * ViaCEP + cidade pelo código IBGE e bairro e rua pelo nome); só o número
   * e o complemento são digitados. Outra UF é recusada. O contato é gravado
   * pelo DatasetSP.save.
   */
  async criarEnderecoEntrega(codparc: number, dto: CreateEnderecoEntregaDto) {
    const local = await this.entrega.ufDoParceiro(codparc);
    if (!local) throw new NotFoundException('Cliente sem cidade no cadastro');

    const complemento = complementoComQuadraLote(dto.quadra, dto.lote, dto.complemento);
    if (complemento.length > 30) {
      throw new BadRequestException(
        `Quadra, lote e complemento juntos passam de 30 caracteres ("${complemento}"). Encurte o complemento.`,
      );
    }

    const endereco = await this.gravacao.endereco(dto.cep);
    if (!endereco.logradouro || !endereco.bairro) {
      throw new BadRequestException('Este CEP não traz logradouro e bairro na base. Use o CEP da rua.');
    }
    if (endereco.uf !== local.uf) {
      throw new BadRequestException(
        `Endereço em ${endereco.uf ?? 'outra UF'}: a entrega precisa ser em ${local.uf}, a UF do cliente.`,
      );
    }
    const chaves = await this.gravacao.chaves(endereco);
    if (dto.codcid && chaves.CODCID !== dto.codcid) {
      throw new BadRequestException(
        `Este CEP é de ${endereco.cidade}, não da cidade de entrega escolhida.`,
      );
    }

    const parceiro = await this.clientesErp.porCodigo(codparc);
    const doc = onlyDigits(parceiro?.cgc_cpf ?? '');
    const documento: Record<string, string> = doc.length === 11 ? { CPF: doc } : { CNPJ: doc };
    if (parceiro?.identinscestad?.trim()) documento.INSCESTAD = parceiro.identinscestad.trim();

    const codcontato = await this.entrega.incluirEndereco(codparc, {
      nome: (dto.descricao?.trim() || `ENTREGA ${endereco.cidade ?? ''}`).toUpperCase().slice(0, 40),
      cep: chaves.CEP,
      codend: chaves.CODEND,
      numero: dto.numero.trim(),
      complemento: complemento || null,
      codbai: chaves.CODBAI,
      codcid: chaves.CODCID,
      documento,
    });
    const [novo] = await this.entrega.enderecos(codparc, codcontato);
    return { ...novo, codcontato };
  }

  /**
   * O format() devolve o endereço só por chave, que é o que o login precisa.
   * Na tela de detalhe os nomes (lidos junto do cliente) vão junto.
   */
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
   * Altera o cliente no ERP pelo DatasetSP.save (o PUT da API REST não
   * funciona): só os campos enviados. Trocar o CEP remapeia as três chaves do
   * endereço.
   *
   * CGC_CPF e TIPPESSOA não entram: são identidade fiscal do parceiro.
   */
  async update(codparc: number, dto: UpdateCustomerDto) {
    const atual = await this.clientesErp.porCodigo(codparc);
    if (!atual) throw new NotFoundException('Cliente não encontrado');

    // As duas juntas ou nenhuma: meia coordenada faria o check-in comparar o
    // GPS com um ponto que não existe.
    if ((dto.latitude === undefined) !== (dto.longitude === undefined)) {
      throw new BadRequestException('Informe latitude e longitude juntas');
    }
    if (dto.postal_code !== undefined && onlyDigits(dto.postal_code).length !== 8) {
      throw new BadRequestException('CEP deve ter 8 dígitos');
    }

    await this.gravacao.alterar(codparc, {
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

    const atualizado = await this.clientesErp.porCodigo(codparc);
    return this.comEnderecoDoErp(atualizado ?? atual);
  }

  /**
   * Resolve o CEP: um cliente do ERP que já mora nele (chaves e nomes em uso)
   * ou o ViaCEP (nomes e código IBGE; as chaves são resolvidas na gravação).
   */
  async findAddress(cep: string) {
    const digits = onlyDigits(cep);
    if (digits.length !== 8) {
      throw new BadRequestException('CEP deve ter 8 dígitos');
    }
    const { codigo_ibge: _ibge, ...endereco } = await this.gravacao.endereco(digits);
    return endereco;
  }

  /**
   * Cria o parceiro no ERP: `POST /v1/parceiros/clientes` (o endereço vai por
   * nome + IBGE e o ERP resolve as chaves), depois vendedor e referência pelo
   * DatasetSP.save, porque o POST os ignora.
   *
   * As colunas AD_ que a API antiga preenchia (AD_PRODUDORRURAL, AD_GARANTIA,
   * AD_ORIGEMAPP) não são enviadas.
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

    const existente = await this.clientesErp.porDocumento(documento);
    if (existente) {
      throw new BadRequestException(`Cliente já cadastrado (código ${existente.codparc})`);
    }
    // O gatilho do TGFPAR recusa vendedor inativo com um ORA-20101 cru.
    if (dto.seller_id && !(await this.clientesErp.vendedorAtivo(dto.seller_id))) {
      throw new BadRequestException(
        `O vendedor ${dto.seller_id} está inativo ou não existe no ERP, e o cliente entra na carteira dele. Peça para ativar o vendedor no ERP.`,
      );
    }
    const { inscricao, classificms } = this.inscricaoEstadual(dto.state_registration);
    const referencia = gravarReferencia(null, dto.reference);
    const codparc = await this.gravacao.incluir({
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
    const criado = await this.clientesErp.porCodigo(codparc);
    return criado ? this.format(criado) : { codparc };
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

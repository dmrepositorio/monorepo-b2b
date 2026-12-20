'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowClockwise, Clock } from '@phosphor-icons/react';
import { apiClient } from '@/lib/api/client';
import { ApiRequestError } from '@/lib/api/unwrap';
import { quantidadeValida } from '@/lib/api/qty';
import { compartilharOuBaixarOrcamento } from '@/lib/orcamento-pdf';
import type {
  CobrancaPix,
  ConfigMercadoPago,
  EnderecoEntrega,
  MeioPagamentoOnline,
  Negociacao,
  OrcamentoDetalhe,
  PagamentoMercadoPago,
  PagamentoMercadoPagoCartaoPayload,
  PagamentosPedidoMercadoPago,
  Pedido,
  PedidoPrincipal,
  OpcaoEntrega,
} from '@/lib/api/types';
import { useSession, useSessionDetalhe } from '@/features/auth/session-provider';
import { useCart } from '@/features/cart/cart-provider';
import { acimaDoMaximo, ajustavel } from '@/features/cart/preco-ajustado';
import { formatBRL } from '@/lib/api/money';
import { cn } from '@/lib/cn';
import { ehEmpresaComCnpj, ehVendedor } from '@/features/auth/vendedor';
import {
  ehStatusAprovado,
  ehStatusPendente,
  ehStatusRecusado,
  mensagemRecusaMercadoPago,
  rotuloStatusMercadoPago,
} from '@/lib/mercadopago/sdk';
import { StepperCheckout, type EtapaCheckout } from './stepper';
import { EtapaItens } from './itens';
import { EtapaTransporte, itensFrete } from './transporte';
import { EnderecoEntregaPicker } from './endereco-entrega';
import { CamposComplemento, CampoObservacao, enderecoDoPrincipal } from './complemento';
import { EtapaPagamento, meiosOnlineDisponiveis } from './pagamento';
import { PagamentoPixMercadoPago } from './pagamento-pix-mp';
import { PagamentoBoletoMercadoPago } from './pagamento-boleto-mp';
import { ehPedidoTeste, ResultadoPedidoTeste } from './faixa-teste-mp';
import { ResumoPedido } from './resumo';
import { ConfirmacaoPedido } from './confirmacao';

const ROTULO_MEIO_ONLINE: Record<MeioPagamentoOnline, string> = {
  cartao: 'Cartão de crédito',
  pix: 'Pix',
  boleto: 'Boleto bancário',
};

type ConflitoCheckout = {
  mensagem: string;
  nunota: number | null;
  teste: boolean;
  pagamentoPendente: PagamentoMercadoPago | null;
  pedido: Pedido | null;
};

export function Checkout({ filial: filialInicial }: { filial: string | null }) {
  const { sessao } = useSession();
  const {
    detalhe,
    carregando: carregandoSessao,
    erro: erroSessao,
    recarregar: recarregarSessao,
  } = useSessionDetalhe(Boolean(sessao));
  const cart = useCart();
  const [etapa, setEtapa] = useState<EtapaCheckout>('itens');
  const [entrega, setEntrega] = useState<OpcaoEntrega | null>(null);
  const [transpEnviada, setTranspEnviada] = useState<number | null>(null);
  const [endereco, setEndereco] = useState<EnderecoEntrega | null>(null);
  const [contatoEnviado, setContatoEnviado] = useState<number | null>(null);
  const [principal, setPrincipal] = useState<PedidoPrincipal | null>(null);
  const [principalInvalido, setPrincipalInvalido] = useState(false);
  const [aguarda, setAguarda] = useState(false);
  const [principalEnviado, setPrincipalEnviado] = useState<number | null>(null);
  const [aguardaEnviado, setAguardaEnviado] = useState(false);
  const [observacao, setObservacao] = useState('');
  const [observacaoEnviada, setObservacaoEnviada] = useState('');
  const [codtipvenda, setCodtipvenda] = useState<number | null>(null);
  const [negociacoes, setNegociacoes] = useState<Negociacao[]>([]);
  const [erroNegociacoes, setErroNegociacoes] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [gerandoOrcamento, setGerandoOrcamento] = useState(false);
  const [orcamentoSalvo, setOrcamentoSalvo] = useState<OrcamentoDetalhe | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [conflito, setConflito] = useState<ConflitoCheckout | null>(null);
  const [avisos, setAvisos] = useState<string[]>([]);
  const [nunota, setNunota] = useState<number | null>(null);
  const [revisaoEnviada, setRevisaoEnviada] = useState<number | null>(null);
  const [revisaoCartEnviada, setRevisaoCartEnviada] = useState<number | null>(null);
  const [codtipvendaEnviado, setCodtipvendaEnviado] = useState<number | null>(
    null,
  );
  const [seqPorProd, setSeqPorProd] = useState<Record<number, number>>({});
  // Unidade ou preço trocado depois do rascunho: só o POST refaz (PATCH não
  // troca nenhum dos dois).
  const [itemPendente, setItemPendente] = useState(false);
  const [confirmado, setConfirmado] = useState<Pedido | null>(null);
  const [pagamentoConfirmado, setPagamentoConfirmado] = useState<PagamentoMercadoPago | null>(
    null,
  );
  const [subtituloConfirmacao, setSubtituloConfirmacao] = useState<string | null>(null);
  const [pix, setPix] = useState<CobrancaPix | null>(null);

  // Mercado Pago (somente empresa com CNPJ; vendedor/anônimo nunca consultam).
  const [configMp, setConfigMp] = useState<ConfigMercadoPago | null>(null);
  const [erroConfigMp, setErroConfigMp] = useState<string | null>(null);
  const [meioOnline, setMeioOnline] = useState<MeioPagamentoOnline | null>(null);
  const [meioOnlineEnviado, setMeioOnlineEnviado] = useState<MeioPagamentoOnline | null>(null);
  const [erroCartao, setErroCartao] = useState<string | null>(null);
  const [pedidoRascunho, setPedidoRascunho] = useState<Pedido | null>(null);
  const [pixMp, setPixMp] = useState<{ pedido: Pedido; pagamento: PagamentoMercadoPago } | null>(
    null,
  );
  const [boletoMp, setBoletoMp] = useState<{
    pedido: Pedido;
    pagamento: PagamentoMercadoPago;
  } | null>(null);
  const [cartaoEmAnalise, setCartaoEmAnalise] = useState<{
    pedido: Pedido;
    pagamento: PagamentoMercadoPago;
  } | null>(null);
  const cartaoFormRef = useRef<HTMLFormElement | null>(null);

  const filial =
    filialInicial ??
    detalhe?.empresa.nomefantasia ??
    detalhe?.empresa.razaosocial ??
    null;
  const codparc = detalhe?.customer?.codparc ?? null;
  const codvend = detalhe?.codvend ?? null;
  const codemp = detalhe?.empresa.codemp ?? null;
  // Vendedor envia pelo cliente em atendimento, com a TOP de vendedor.
  const vendedor = ehVendedor(sessao);
  const podePagarOnline = ehEmpresaComCnpj(detalhe);

  const carregarNegociacoes = useCallback(async () => {
    if (codvend == null) return;
    setErroNegociacoes(null);
    try {
      const lista = await apiClient<Negociacao[]>(
        `/negotiations?seller_id=${codvend}`,
      );
      setNegociacoes(lista);
      setCodtipvenda((atual) => atual ?? lista[0]?.codtipvenda ?? null);
    } catch (err) {
      setErroNegociacoes(mensagemDe(err));
    }
  }, [codvend]);

  const carregarConfigMp = useCallback(async () => {
    if (!podePagarOnline) return;
    setErroConfigMp(null);
    try {
      const cfg = await apiClient<ConfigMercadoPago>('/payments/mercadopago/config');
      setConfigMp(cfg);
      const disponiveis = meiosOnlineDisponiveis(cfg);
      setMeioOnline((atual) => (atual && disponiveis.includes(atual) ? atual : null));
    } catch (err) {
      setConfigMp(null);
      setErroConfigMp(mensagemDe(err));
    }
  }, [podePagarOnline]);

  useEffect(() => {
    void carregarNegociacoes();
  }, [carregarNegociacoes]);

  useEffect(() => {
    if (!podePagarOnline) return;
    void carregarConfigMp();
  }, [podePagarOnline, carregarConfigMp]);

  async function atualizar() {
    setErro(null);
    setConflito(null);
    if (!detalhe) {
      recarregarSessao();
      return;
    }
    await Promise.all([
      carregarNegociacoes(),
      podePagarOnline ? carregarConfigMp() : Promise.resolve(),
    ]);
    if (nunota && nunota > 0 && !pedidoRascunho?.teste) {
      try {
        const pedido = await apiClient<Pedido>(`/orders/${nunota}`);
        setPedidoRascunho(pedido);
        if (pedido.avisos?.length) setAvisos(pedido.avisos);
      } catch (err) {
        setErro(mensagemDe(err));
      }
    }
  }

  function lembrarRascunho(
    pedido: Pedido,
    revisao: number,
    pagamento: number | null,
    online: MeioPagamentoOnline | null,
    transp: number | null,
    contato: number | null,
    nunotaPrincipal: number | null,
    aguardaComplemento: boolean,
    obs: string,
    revisaoCart: number = cart.revisao,
  ) {
    setNunota(pedido.nunota);
    setPedidoRascunho(pedido);
    setRevisaoEnviada(revisao);
    setRevisaoCartEnviada(revisaoCart);
    setCodtipvendaEnviado(pagamento);
    setMeioOnlineEnviado(pedido.pagamento_online ?? online);
    setTranspEnviada(transp);
    setContatoEnviado(contato);
    setPrincipalEnviado(nunotaPrincipal);
    setAguardaEnviado(aguardaComplemento);
    setObservacaoEnviada(obs);
    setItemPendente(false);
    const map: Record<number, number> = {};
    for (const it of pedido.itens ?? []) map[it.codprod] = it.sequencia;
    setSeqPorProd(map);
    if (pedido.avisos?.length) setAvisos(pedido.avisos);
  }

  // Ao sair de um rascunho de teste (nunota < 0) para envio tradicional,
  // esquece o rascunho de teste mantendo `revisaoEnviada` para que o novo
  // POST /orders suba com revisão+1 e nunca tente confirmar nunota negativo.
  function limparRascunhoTesteSeHouver() {
    if ((nunota != null && nunota < 0) || pedidoRascunho?.teste) {
      setNunota(null);
      setPedidoRascunho(null);
      setMeioOnlineEnviado(null);
      setCodtipvendaEnviado(null);
      setSeqPorProd({});
    }
  }

  async function onQty(codprod: number, quantidade: number) {
    cart.setQty(codprod, quantidade);
    const seq = seqPorProd[codprod];
    if (!nunota || nunota < 0 || pedidoRascunho?.teste || seq == null) return;
    try {
      await apiClient(`/orders/${nunota}/itens`, {
        method: 'PATCH',
        body: { sequencia: seq, quantidade },
      });
      setRevisaoCartEnviada(cart.revisao + 1);
    } catch {
      // Falhou o PATCH: o POST com revisão maior no envio refaz o rascunho.
    }
  }

  // Outra unidade não tem PATCH: esquece a sequência do rascunho, assim a
  // quantidade nova não vai como se fosse da unidade antiga, e o envio
  // refaz o rascunho mesmo que outro PATCH tenha dado certo depois.
  function onUnidade(codprod: number, codvol: string) {
    cart.setUnidade(codprod, codvol);
    if (nunota) setItemPendente(true);
    setSeqPorProd((prev) => {
      const next = { ...prev };
      delete next[codprod];
      return next;
    });
  }

  // Preço ajustado só vai no POST: marca para refazer o rascunho, mesmo que
  // um PATCH de quantidade acerte a revisão depois.
  function onPreco(codprod: number, preco: number | null) {
    cart.setPreco(codprod, preco);
    if (nunota) setItemPendente(true);
  }

  async function onRemove(codprod: number) {
    const seq = seqPorProd[codprod];
    cart.remove(codprod);
    if (!nunota || nunota < 0 || pedidoRascunho?.teste || seq == null) return;
    try {
      await apiClient(`/orders/${nunota}/itens/${seq}`, { method: 'DELETE' });
      setRevisaoCartEnviada(cart.revisao + 1);
      setSeqPorProd((prev) => {
        const next = { ...prev };
        delete next[codprod];
        return next;
      });
    } catch {
      // Mesma saída do PATCH: o reenvio com revisão maior reconstrói.
    }
  }

  function avancar() {
    setErro(null);
    setConflito(null);
    if (etapa === 'itens') {
      if (cart.itens.length === 0) {
        setErro('Inclua ao menos um item para avançar.');
        return;
      }
      setEtapa('transporte');
      return;
    }
    if (etapa === 'transporte') {
      const falta = faltaNaEntrega();
      if (falta) {
        setErro(falta);
        return;
      }
      setEtapa('pagamento');
      return;
    }
    if (meioOnline === 'cartao') {
      cartaoFormRef.current?.requestSubmit();
      return;
    }
    if (meioOnline === 'pix' || meioOnline === 'boleto') {
      void enviarPagamentoOnline(meioOnline);
      return;
    }
    void enviar();
  }

  // Endereço salvo (codcontato) vai com transportadora escolhida para a
  // cidade dele; a API recusa sem. O do cadastro segue como sempre foi.
  // Complemento herda entrega e transportadora do principal: a API resolve.
  function faltaNaEntrega(): string | null {
    if (principalInvalido) {
      return 'Corrija o Nº do pedido principal (ou limpe o campo) para continuar.';
    }
    if (principal) return null;
    if (!endereco) return 'Defina a cidade e o endereço de entrega.';
    if (endereco.codcontato != null && !entrega) {
      return 'Escolha a transportadora para a cidade do endereço de entrega.';
    }
    return null;
  }

  // Trocar cidade/endereço muda as transportadoras que atendem: a escolhida
  // deixa de valer.
  function escolherEndereco(novo: EnderecoEntrega | null) {
    setEndereco(novo);
    setEntrega(null);
  }

  // Outro principal = outra entrega herdada: a transportadora escolhida
  // antes deixa de valer.
  // Complemento sai na forma de pagamento do principal (a API garante).
  function escolherPrincipal(p: PedidoPrincipal | null, invalido: boolean) {
    if ((p?.nunota ?? null) !== (principal?.nunota ?? null)) setEntrega(null);
    if (p) {
      limparRascunhoTesteSeHouver();
      setCodtipvenda(p.codtipvenda);
      setMeioOnline(null);
    }
    setPrincipal(p);
    setPrincipalInvalido(invalido);
  }

  async function gerarOrcamento() {
    if (carregandoSessao || codemp == null) {
      setErro('Aguarde o carregamento dos dados da sessão.');
      return;
    }
    if (!codparc) {
      setErro('Escolha o cliente antes de gerar o orçamento.');
      return;
    }
    if (cart.itens.length === 0) {
      setErro('Inclua ao menos um item para gerar o orçamento.');
      return;
    }
    setGerandoOrcamento(true);
    setErro(null);
    try {
      const codcontato = principal ? null : (endereco?.codcontato ?? null);
      const obs = observacao.trim();
      const orcamento = await apiClient<OrcamentoDetalhe>('/orcamentos', {
        method: 'POST',
        body: {
          codparc,
          codemp,
          codtipvenda: codtipvenda ?? undefined,
          codparctransp: entrega?.codparc ?? undefined,
          codcontato_entrega: codcontato ?? undefined,
          ciffob: entrega?.cif_fob ?? undefined,
          vlrfrete: entrega?.vlrfrete || undefined,
          observacao: obs || undefined,
          itens: cart.itens.map((i) => ({
            codprod: i.codprod,
            quantidade: i.quantidade,
            codvol: i.unidades ? (i.unidade ?? undefined) : undefined,
            valor_unitario: i.preco ?? undefined,
            preco_ajustado:
              vendedor && ajustavel(i) ? (i.preco_ajustado ?? undefined) : undefined,
          })),
        },
      });
      setOrcamentoSalvo(orcamento);
      await compartilharOuBaixarOrcamento(orcamento.id, orcamento.cliente_nome);
    } catch (err) {
      setErro(mensagemDe(err));
    } finally {
      setGerandoOrcamento(false);
    }
  }

  function montarContextoRascunho(pagamentoOnline: MeioPagamentoOnline | null) {
    const codparctransp = entrega?.codparc ?? null;
    // Complemento: a API ignora o endereço e herda o do principal.
    const codcontato = principal ? null : (endereco?.codcontato ?? null);
    const nunotaPrincipal = principal?.nunota ?? null;
    const obs = observacao.trim();
    const codtipvendaEfetivo = pagamentoOnline ? null : codtipvenda;
    return {
      codparctransp,
      codcontato,
      nunotaPrincipal,
      obs,
      codtipvendaEfetivo,
    };
  }

  function persistirRevisaoNoCarrinho(alvo: number, atual: number = cart.revisao): number {
    if (alvo <= atual) return atual;
    const sincronizada = cart.sincronizarRevisao(alvo);
    return typeof sincronizada === 'number' && Number.isFinite(sincronizada)
      ? sincronizada
      : atual;
  }

  async function criarOuAtualizarRascunho(
    pagamentoOnline: MeioPagamentoOnline | null,
    revisao: number,
    lembrar: boolean,
  ): Promise<{ pedido: Pedido; revisaoUsada: number; revisaoCart: number }> {
    const revisaoCart = persistirRevisaoNoCarrinho(revisao, cart.revisao);
    const ctx = montarContextoRascunho(pagamentoOnline);
    const body: Record<string, unknown> = {
      uuid: cart.uuid,
      revisao,
      origem: vendedor ? 'vendedor' : 'empresa',
      codparc,
      codvend,
      codemp,
      // O ERP decide CIF/FOB pela transportadora e o total; o valor
      // vai só como estimativa — a API grava o frete calculado.
      tipfrete: 'S',
      codparctransp: ctx.codparctransp ?? undefined,
      // Só endereço salvo; o do cadastro o ERP já usa sozinho.
      codcontato_entrega: ctx.codcontato ?? undefined,
      nunota_principal: ctx.nunotaPrincipal ?? undefined,
      aguarda_complemento: aguarda || undefined,
      observacao: ctx.obs || undefined,
      vlrfrete: entrega?.vlrfrete || undefined,
      itens: cart.itens.map((i) => ({
        codprod: i.codprod,
        quantidade: i.quantidade,
        // Carrinho antigo (sem `unidades`) vai sem: a API usa a padrão.
        codvol: i.unidades ? (i.unidade ?? undefined) : undefined,
        // Na unidade da linha; só o vendedor ajusta, e não em promoção.
        preco_ajustado:
          vendedor && ajustavel(i) ? (i.preco_ajustado ?? undefined) : undefined,
      })),
    };

    if (pagamentoOnline) {
      // Pagamento online: NÃO enviar codtipvenda do Mercado Pago (a API substitui).
      body.pagamento_online = pagamentoOnline;
    } else {
      body.codtipvenda = codtipvenda;
    }

    const pedido = await apiClient<Pedido>('/orders', {
      method: 'POST',
      body,
    });
    const revisaoServidor = lerRevisaoValida(pedido.revisao);
    const revisaoUsada =
      revisaoServidor != null ? Math.max(revisao, revisaoServidor) : revisao;
    const revisaoCartFinal = persistirRevisaoNoCarrinho(revisaoUsada, revisaoCart);
    if (lembrar) {
      lembrarRascunho(
        pedido,
        revisaoUsada,
        ctx.codtipvendaEfetivo,
        pagamentoOnline,
        ctx.codparctransp,
        ctx.codcontato,
        ctx.nunotaPrincipal,
        aguarda,
        ctx.obs,
        revisaoCartFinal,
      );
    }
    return { pedido, revisaoUsada, revisaoCart: revisaoCartFinal };
  }

  async function garantirRascunho(
    pagamentoOnline: MeioPagamentoOnline | null,
    opcoes?: { forcarNovaRevisao?: boolean; lembrar?: boolean },
  ): Promise<{ pedido: Pedido; revisaoUsada: number; revisaoCart: number; gravou: boolean }> {
    const ctx = montarContextoRascunho(pagamentoOnline);

    const headerMudou =
      ctx.codtipvendaEfetivo !== codtipvendaEnviado ||
      pagamentoOnline !== meioOnlineEnviado ||
      ctx.codparctransp !== transpEnviada ||
      ctx.codcontato !== contatoEnviado ||
      ctx.nunotaPrincipal !== principalEnviado ||
      aguarda !== aguardaEnviado ||
      ctx.obs !== observacaoEnviada;
    const precisaGravar =
      Boolean(opcoes?.forcarNovaRevisao) ||
      nunota == null ||
      revisaoCartEnviada !== cart.revisao ||
      headerMudou ||
      itemPendente;

    if (!precisaGravar) {
      const revisaoAtual = revisaoEnviada ?? cart.revisao;
      if (pedidoRascunho && pedidoRascunho.nunota === nunota) {
        return {
          pedido: pedidoRascunho,
          revisaoUsada: revisaoAtual,
          revisaoCart: cart.revisao,
          gravou: false,
        };
      }
      if (nunota != null && nunota > 0 && !pedidoRascunho?.teste) {
        const pedido = await apiClient<Pedido>(`/orders/${nunota}`);
        return {
          pedido,
          revisaoUsada: revisaoAtual,
          revisaoCart: cart.revisao,
          gravou: false,
        };
      }
    }

    let revisao = cart.revisao;
    if (revisaoEnviada != null && revisao <= revisaoEnviada) {
      revisao = revisaoEnviada + 1;
    }

    const gravado = await criarOuAtualizarRascunho(
      pagamentoOnline,
      revisao,
      opcoes?.lembrar ?? true,
    );
    return {
      pedido: gravado.pedido,
      revisaoUsada: gravado.revisaoUsada,
      revisaoCart: gravado.revisaoCart,
      gravou: true,
    };
  }

  function validarAntesDeEnviar(exigirCodtipvenda: boolean): boolean {
    if (erroSessao) {
      setErro(erroSessao);
      return false;
    }
    if (carregandoSessao || codvend == null || codemp == null) {
      setErro('Aguarde o carregamento dos dados da sessão.');
      return false;
    }
    if (!codparc) {
      setErro(
        vendedor
          ? 'Escolha o cliente antes de enviar o pedido.'
          : 'Sua sessão não tem cliente vinculado. Entre de novo.',
      );
      return false;
    }
    if (exigirCodtipvenda && !codtipvenda) {
      setErro('Escolha a condição de pagamento.');
      return false;
    }
    const invalido = cart.itens.find(
      (it) => !quantidadeValida(it.quantidade, it.agrupamento_minimo),
    );
    if (invalido) {
      setErro(
        `A quantidade de ${invalido.descrprod ?? invalido.codprod} precisa ser múltiplo de ${invalido.agrupamento_minimo}. Fora disso o ERP recusa o pedido inteiro.`,
      );
      return false;
    }
    const faltaEntrega = faltaNaEntrega();
    if (faltaEntrega) {
      setErro(faltaEntrega);
      return false;
    }
    return true;
  }

  function abrirPagamentoPendente(
    pagamento: PagamentoMercadoPago,
    pedidoBase: Pedido | null,
  ) {
    const pedidoParaTela: Pedido =
      pedidoBase && pedidoBase.nunota === pagamento.nunota
        ? pedidoBase
        : {
            nunota: pagamento.nunota,
            numnota: null,
            dtneg: null,
            codparc: codparc ?? 0,
            nomeparc: detalhe?.customer?.nomeparc ?? sessao?.customer?.nomeparc ?? null,
            valor: pagamento.valor,
            status: null,
            status_desc: null,
            pendente: true,
            rascunho: true,
            teste: Boolean(pagamento.teste || pagamento.nunota < 0),
          };
    cart.clear();
    setConflito(null);
    setErro(null);
    setErroCartao(null);
    if (pagamento.metodo === 'pix') {
      setPixMp({ pedido: pedidoParaTela, pagamento });
      return;
    }
    if (pagamento.metodo === 'boleto') {
      setBoletoMp({ pedido: pedidoParaTela, pagamento });
      return;
    }
    setCartaoEmAnalise({ pedido: pedidoParaTela, pagamento });
  }

  async function enviarPagamentoOnline(
    meio: MeioPagamentoOnline,
    cartao?: PagamentoMercadoPagoCartaoPayload,
  ) {
    if (!podePagarOnline || principal) return;
    if (!validarAntesDeEnviar(false)) return;

    const nunotaAntes = nunota;
    const meioAntes = meioOnlineEnviado;
    let pedidoAtual: Pedido | null = null;

    setEnviando(true);
    setErro(null);
    setErroCartao(null);
    setConflito(null);
    setAvisos([]);

    try {
      // Pedido nasce rascunho no ERP; front NÃO chama `/confirmar` no pagamento online.
      const inicial = await garantirRascunho(meio, { lembrar: false });
      let pedido = inicial.pedido;
      let revisaoUsada = inicial.revisaoUsada;
      let revisaoCartUsada = inicial.revisaoCart;
      let gravouRascunho = inicial.gravou;
      pedidoAtual = pedido;

      const lembrarPedidoAtual = () => {
        if (!gravouRascunho) return;
        const ctx = montarContextoRascunho(meio);
        lembrarRascunho(
          pedido,
          revisaoUsada,
          ctx.codtipvendaEfetivo,
          meio,
          ctx.codparctransp,
          ctx.codcontato,
          ctx.nunotaPrincipal,
          aguarda,
          ctx.obs,
          revisaoCartUsada,
        );
      };

      // Nunca enviar POST /payments/mercadopago com método diferente do pedido.
      if (pedido.pagamento_online && pedido.pagamento_online !== meio) {
        setConflito({
          mensagem: `Este pedido já foi criado para pagamento com ${ROTULO_MEIO_ONLINE[pedido.pagamento_online]}. Conclua o pagamento no meio original ou acompanhe o pedido.`,
          nunota: pedido.nunota,
          teste: ehPedidoTeste(pedido),
          pagamentoPendente: null,
          pedido,
        });
        return;
      }

      if (
        pedido.duplicado &&
        nunotaAntes != null &&
        pedido.nunota === nunotaAntes &&
        meioAntes !== meio
      ) {
        setMeioOnlineEnviado(meioAntes);
        setConflito({
          mensagem: meioAntes
            ? `Este pedido já foi criado para pagamento com ${ROTULO_MEIO_ONLINE[meioAntes]}. Não é possível cobrar com ${ROTULO_MEIO_ONLINE[meio]} no mesmo rascunho.`
            : `Este pedido já foi criado como pagamento tradicional. Não é possível cobrar com ${ROTULO_MEIO_ONLINE[meio]} no mesmo rascunho.`,
          nunota: pedido.nunota,
          teste: ehPedidoTeste(pedido),
          pagamentoPendente: null,
          pedido,
        });
        return;
      }

      // Após reload (nunota null), o POST /orders pode devolver um rascunho já
      // existente (`duplicado: true`). Conferimos antes de cobrar para nunca
      // enviar método diferente ou duplicar cobrança pendente válida.
      if (pedido.duplicado && !ehPedidoTeste(pedido)) {
        let consulta: PagamentosPedidoMercadoPago;
        try {
          consulta = await apiClient<PagamentosPedidoMercadoPago>(
            `/payments/mercadopago/orders/${pedido.nunota}`,
          );
        } catch (errConsulta) {
          const msgConsulta = mensagemConsultaDuplicado(errConsulta);
          if (meio === 'cartao') {
            setErroCartao(msgConsulta);
          } else {
            setErro(msgConsulta);
          }
          return;
        }

        const ultimo = consulta?.ultimo_pagamento ?? null;
        if (consulta?.pedido_confirmado || (ultimo && ehStatusAprovado(ultimo.status))) {
          cart.clear();
          setSubtituloConfirmacao('Pagamento aprovado pelo Mercado Pago');
          setPix(null);
          setPagamentoConfirmado(ultimo);
          setConfirmado({
            ...pedido,
            rascunho: false,
            teste: Boolean(pedido.teste || ultimo?.teste),
          });
          return;
        }
        if (ultimo && ultimo.metodo !== meio) {
          setMeioOnlineEnviado(ultimo.metodo);
          setConflito({
            mensagem: `Este pedido já possui um pagamento iniciado via ${ROTULO_MEIO_ONLINE[ultimo.metodo]}. Não é possível pagar com ${ROTULO_MEIO_ONLINE[meio]} no mesmo pedido.`,
            nunota: pedido.nunota,
            teste: ehPedidoTeste(pedido, ultimo),
            pagamentoPendente: ehStatusPendente(ultimo.status) ? ultimo : null,
            pedido,
          });
          return;
        }
        if (ultimo && ultimo.metodo === meio && ehStatusPendente(ultimo.status)) {
          abrirPagamentoPendente(ultimo, pedido);
          return;
        }

        // Após reload (nunotaAntes == null), rascunho duplicado sem pagamento_online
        // e sem ultimo_pagamento no GET não pode ser cobrado (pode ter sido criado
        // com CODTIPVENDA de outro meio): refaz o rascunho com revisão+1 e persiste
        // a nova revisão no carrinho para sobreviver a novos reloads.
        if (nunotaAntes == null && !pedido.pagamento_online && !ultimo) {
          const baseRevisao = Math.max(
            revisaoUsada,
            revisaoCartUsada,
            lerRevisaoValida(pedido.revisao) ?? 0,
          );
          const novaRevisao = baseRevisao + 1;
          const refeito = await criarOuAtualizarRascunho(meio, novaRevisao, false);
          const novoPedido = refeito.pedido;
          pedido = novoPedido;
          revisaoUsada = refeito.revisaoUsada;
          revisaoCartUsada = refeito.revisaoCart;
          gravouRascunho = true;
          pedidoAtual = novoPedido;

          if (novoPedido.pagamento_online && novoPedido.pagamento_online !== meio) {
            setConflito({
              mensagem: `Este pedido já foi criado para pagamento com ${ROTULO_MEIO_ONLINE[novoPedido.pagamento_online]}. Conclua o pagamento no meio original ou acompanhe o pedido.`,
              nunota: novoPedido.nunota,
              teste: ehPedidoTeste(novoPedido),
              pagamentoPendente: null,
              pedido: novoPedido,
            });
            return;
          }
          if (novoPedido.duplicado && novoPedido.pagamento_online !== meio) {
            setConflito({
              mensagem:
                'Não foi possível confirmar o meio de pagamento do pedido duplicado. Acompanhe o pedido ou tente novamente.',
              nunota: novoPedido.nunota,
              teste: ehPedidoTeste(novoPedido),
              pagamentoPendente: null,
              pedido: novoPedido,
            });
            return;
          }
        }
      }

      lembrarPedidoAtual();

      const payloadPagamento: Record<string, unknown> = {
        nunota: pedido.nunota,
        metodo: meio,
      };
      if (meio === 'cartao' && cartao) {
        payloadPagamento.token = cartao.token;
        payloadPagamento.payment_method_id = cartao.payment_method_id;
        payloadPagamento.installments = cartao.installments;
        if (cartao.issuer_id) {
          payloadPagamento.issuer_id = cartao.issuer_id;
        }
      }

      const pagamento = await apiClient<PagamentoMercadoPago>('/payments/mercadopago', {
        method: 'POST',
        body: payloadPagamento,
      });

      if (meio === 'cartao') {
        if (ehStatusAprovado(pagamento.status) || pagamento.pedido_confirmado) {
          cart.clear();
          setSubtituloConfirmacao('Pagamento aprovado pelo Mercado Pago');
          setPix(null);
          setPagamentoConfirmado(pagamento);
          setConfirmado({
            ...pedido,
            rascunho: false,
            teste: Boolean(pedido.teste || pagamento.teste),
          });
          return;
        }
        if (ehStatusRecusado(pagamento.status)) {
          setErroCartao(mensagemRecusaMercadoPago(pagamento.status_detail));
          return;
        }
        if (ehStatusPendente(pagamento.status)) {
          cart.clear();
          setCartaoEmAnalise({ pedido, pagamento });
          return;
        }
        setErroCartao(
          'Não foi possível concluir o pagamento no cartão. Tente novamente ou escolha outro meio.',
        );
        return;
      }

      if (meio === 'pix') {
        // Limpa o carrinho assim que o Pix é gerado (inclusive em pedido de teste);
        // pedido normal continua pagável em /pedidos/:nunota.
        cart.clear();
        if (ehStatusAprovado(pagamento.status) || pagamento.pedido_confirmado) {
          setSubtituloConfirmacao('Pix aprovado pelo Mercado Pago');
          setPix(null);
          setPagamentoConfirmado(pagamento);
          setConfirmado({
            ...pedido,
            rascunho: false,
            teste: Boolean(pedido.teste || pagamento.teste),
          });
          return;
        }
        setPixMp({ pedido, pagamento });
        return;
      }

      // Boleto: pedido fica aguardando pagamento até compensar.
      cart.clear();
      setBoletoMp({ pedido, pagamento });
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 409) {
        setConflito(
          extrairConflito409(
            err,
            pedidoAtual ?? pedidoRascunho,
            pedidoAtual?.nunota ?? nunota,
          ),
        );
        return;
      }
      const msg = mensagemDe(err);
      if (meio === 'cartao') {
        setErroCartao(msg);
      } else {
        setErro(msg);
      }
    } finally {
      setEnviando(false);
    }
  }

  async function enviar() {
    if (!validarAntesDeEnviar(true)) return;

    const nunotaAntes = nunota;
    const eraPedidoTeste =
      (nunota != null && nunota < 0) || Boolean(pedidoRascunho?.teste);
    if (eraPedidoTeste) {
      limparRascunhoTesteSeHouver();
    }

    let pedidoAtual: Pedido | null = null;
    setEnviando(true);
    setErro(null);
    setConflito(null);
    setAvisos([]);

    try {
      const inicial = await garantirRascunho(null, {
        forcarNovaRevisao: eraPedidoTeste,
        lembrar: false,
      });
      let pedido = inicial.pedido;
      let revisaoUsada = inicial.revisaoUsada;
      let revisaoCartUsada = inicial.revisaoCart;
      let gravou = inicial.gravou;
      pedidoAtual = pedido;

      // Após reload (nunotaAntes == null), um POST /orders tradicional pode
      // devolver `duplicado: true` apontando para um rascunho online anterior
      // (ou de outra condição). Sem refazer com revisão maior (persistida no
      // carrinho), o `/confirmar` levaria 409 do D4. Reenvio de rede de um
      // rascunho tradicional com a mesma condição mantém `duplicado: true`.
      if (pedido.duplicado && nunotaAntes == null) {
        const ehTesteDuplicado = pedido.nunota < 0 || ehPedidoTeste(pedido);
        const codtipvendaDiferente =
          pedido.pagamento?.codtipvenda != null &&
          codtipvenda != null &&
          pedido.pagamento.codtipvenda !== codtipvenda;
        let precisaRefazer =
          ehTesteDuplicado || Boolean(pedido.pagamento_online) || codtipvendaDiferente;

        if (
          podePagarOnline &&
          !ehTesteDuplicado &&
          (precisaRefazer || pedido.pagamento?.codtipvenda == null)
        ) {
          let consulta: PagamentosPedidoMercadoPago;
          try {
            consulta = await apiClient<PagamentosPedidoMercadoPago>(
              `/payments/mercadopago/orders/${pedido.nunota}`,
            );
          } catch (errConsulta) {
            setErro(mensagemConsultaDuplicado(errConsulta));
            return;
          }

          const ultimo = consulta?.ultimo_pagamento ?? null;
          if (consulta?.pedido_confirmado || (ultimo && ehStatusAprovado(ultimo.status))) {
            cart.clear();
            setSubtituloConfirmacao('Pagamento aprovado pelo Mercado Pago');
            setPix(null);
            setPagamentoConfirmado(ultimo);
            setConfirmado({
              ...pedido,
              rascunho: false,
              teste: Boolean(pedido.teste || ultimo?.teste),
            });
            return;
          }
          if (ultimo && ehStatusPendente(ultimo.status)) {
            setConflito({
              mensagem: `Este pedido já possui um pagamento pendente via ${ROTULO_MEIO_ONLINE[ultimo.metodo]}. Conclua ou aguarde o pagamento online em vez de enviar como tradicional.`,
              nunota: pedido.nunota,
              teste: ehPedidoTeste(pedido, ultimo),
              pagamentoPendente: ultimo,
              pedido,
            });
            return;
          }
          if (consulta?.status_pedido != null) {
            precisaRefazer = true;
          }
        }

        if (precisaRefazer) {
          const baseRevisao = Math.max(
            revisaoUsada,
            revisaoCartUsada,
            lerRevisaoValida(pedido.revisao) ?? 0,
          );
          const novaRevisao = baseRevisao + 1;
          const refeito = await criarOuAtualizarRascunho(null, novaRevisao, false);
          pedido = refeito.pedido;
          revisaoUsada = refeito.revisaoUsada;
          revisaoCartUsada = refeito.revisaoCart;
          gravou = true;
          pedidoAtual = pedido;
        }
      }

      // Nunca chamar POST /orders/{nunota}/confirmar com nunota negativo ou pedido de teste.
      if (pedido.nunota < 0 || ehPedidoTeste(pedido)) {
        setRevisaoEnviada(revisaoUsada);
        setNunota(null);
        setPedidoRascunho(null);
        setMeioOnlineEnviado(null);
        setCodtipvendaEnviado(null);
        setSeqPorProd({});
        setErro(
          'Não é possível confirmar um pedido de teste pelo envio tradicional. Tente novamente.',
        );
        return;
      }

      if (gravou) {
        const ctx = montarContextoRascunho(null);
        lembrarRascunho(
          pedido,
          revisaoUsada,
          ctx.codtipvendaEfetivo,
          null,
          ctx.codparctransp,
          ctx.codcontato,
          ctx.nunotaPrincipal,
          aguarda,
          ctx.obs,
          revisaoCartUsada,
        );
      }

      // Pix: a API gera no confirmar, na ordem que a TOP exige, e devolve a
      // cobrança junto.
      const enviado = await apiClient<Pedido>(
        `/orders/${pedido.nunota}/confirmar`,
        { method: 'POST' },
      );
      // Os avisos do POST (desconto que vai para liberação) não podem sumir
      // quando o confirmar também traz os dele.
      const final: Pedido = {
        ...enviado,
        avisos: [...(pedido.avisos ?? []), ...(enviado.avisos ?? [])],
        duplicado: pedido.duplicado,
        bloqueado: enviado.bloqueado ?? pedido.bloqueado,
      };
      cart.clear();
      setSubtituloConfirmacao(null);
      setPagamentoConfirmado(null);
      setPix(enviado.pix ?? null);
      setConfirmado(final);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 409) {
        setConflito(
          extrairConflito409(
            err,
            pedidoAtual ?? pedidoRascunho,
            pedidoAtual?.nunota ?? nunota,
          ),
        );
      } else {
        setErro(mensagemDe(err));
      }
    } finally {
      setEnviando(false);
    }
  }

  if (confirmado) {
    return (
      <main className="container-b2b py-10">
        {ehPedidoTeste(confirmado, pagamentoConfirmado) ? (
          <ResultadoPedidoTeste
            pedido={confirmado}
            pagamento={pagamentoConfirmado}
          />
        ) : (
          <ConfirmacaoPedido
            pedido={confirmado}
            pix={pix}
            subtituloPagamento={subtituloConfirmacao}
          />
        )}
      </main>
    );
  }

  if (pixMp) {
    return (
      <main className="container-b2b py-10">
        <PagamentoPixMercadoPago
          pedido={pixMp.pedido}
          inicial={pixMp.pagamento}
          onAprovado={(pagamentoAprovado) => {
            setSubtituloConfirmacao('Pix aprovado pelo Mercado Pago');
            setPix(null);
            setPagamentoConfirmado(pagamentoAprovado);
            setConfirmado({
              ...pixMp.pedido,
              rascunho: false,
              teste: Boolean(pixMp.pedido.teste || pagamentoAprovado.teste),
            });
            setPixMp(null);
          }}
        />
      </main>
    );
  }

  if (boletoMp) {
    return (
      <main className="container-b2b py-10">
        <PagamentoBoletoMercadoPago pedido={boletoMp.pedido} pagamento={boletoMp.pagamento} />
      </main>
    );
  }

  if (cartaoEmAnalise) {
    if (ehPedidoTeste(cartaoEmAnalise.pedido, cartaoEmAnalise.pagamento)) {
      return (
        <main className="container-b2b py-10">
          <ResultadoPedidoTeste
            pedido={cartaoEmAnalise.pedido}
            pagamento={cartaoEmAnalise.pagamento}
          />
        </main>
      );
    }
    return (
      <main className="container-b2b py-10">
        <section className="mx-auto max-w-[560px] rounded-card border border-line bg-card px-6 py-10 text-center shadow-card">
          <Clock size={44} weight="bold" className="mx-auto text-warn" />
          <h1 className="mt-4 text-[22px] font-extrabold text-ink">
            Pagamento em análise
          </h1>
          <p className="mt-2 text-[14px] text-muted">
            O pedido {cartaoEmAnalise.pedido.nunota} foi registrado e o pagamento está em análise
            pelo Mercado Pago. Assim que for aprovado, o pedido será confirmado
            automaticamente.
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <Link
              href={`/pedidos/${cartaoEmAnalise.pedido.nunota}`}
              className="inline-flex h-control items-center rounded-control bg-accent px-5 text-[14px] font-extrabold text-white shadow-accent-sm hover:bg-accent-hover"
            >
              Ver pedido
            </Link>
            <Link
              href="/busca"
              className="inline-flex h-control items-center rounded-control border border-line px-5 text-[14px] font-bold text-ink-2 hover:bg-warm-2"
            >
              Continuar comprando
            </Link>
          </div>
        </section>
      </main>
    );
  }

  const titulo = nunota
    ? nunota < 0
      ? `Pedido de teste (${cart.count})`
      : `Pedido ${nunota} (${cart.count})`
    : `Pedido (${cart.hydrated ? cart.count : 0})`;

  const freteCobrado =
    entrega && entrega.cif_fob === 'F' ? entrega.vlrfrete : 0;
  const totalEstimado = cart.subtotal + freteCobrado;

  const rascunhoSincronizado =
    pedidoRascunho != null &&
    nunota != null &&
    pedidoRascunho.nunota === nunota &&
    revisaoCartEnviada === cart.revisao &&
    !itemPendente &&
    meioOnline === meioOnlineEnviado &&
    (entrega?.codparc ?? null) === transpEnviada &&
    (principal ? null : (endereco?.codcontato ?? null)) === contatoEnviado &&
    (principal?.nunota ?? null) === principalEnviado &&
    aguarda === aguardaEnviado &&
    observacao.trim() === observacaoEnviada &&
    Number.isFinite(pedidoRascunho.valor) &&
    pedidoRascunho.valor > 0;

  const valorCartao = rascunhoSincronizado ? pedidoRascunho.valor : totalEstimado;
  const valorCartaoEstimado = !rascunhoSincronizado;

  const labelAvancar =
    etapa !== 'pagamento'
      ? 'Avançar'
      : meioOnline === 'cartao'
        ? 'Pagar com cartão'
        : meioOnline === 'pix'
          ? 'Pagar com Pix'
          : meioOnline === 'boleto'
            ? 'Gerar boleto'
            : 'Enviar pedido';

  const negociacao = negociacoes.find((n) => n.codtipvenda === codtipvenda) ?? null;
  const estouro = vendedor ? acimaDoMaximo(cart.itens, negociacao) : null;

  const bloquearEnvio =
    carregandoSessao ||
    !!erroSessao ||
    !codparc ||
    (etapa === 'pagamento' && !meioOnline && !codtipvenda);

  return (
    <main className="container-b2b py-8 loja:py-10">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[24px] font-extrabold text-ink">{titulo}</h1>
        <button
          type="button"
          onClick={() => void atualizar()}
          aria-label="Atualizar"
          className="flex size-10 items-center justify-center rounded-control border border-line bg-card text-ink-2 transition hover:bg-warm-2"
        >
          <ArrowClockwise size={18} weight="bold" />
        </button>
      </header>

      {vendedor ? (
        <p className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-control border border-line bg-accent-soft px-4 py-3 text-[13.5px] text-ink-2">
          {sessao?.customer ? (
            <span>
              Pedido para <strong className="text-ink">{sessao.customer.nomeparc}</strong>
              {codparc != null ? (
                <>
                  {' '}
                  <span className="font-mono text-muted">#{codparc}</span>
                </>
              ) : null}
            </span>
          ) : (
            <strong className="text-ink">Nenhum cliente em atendimento.</strong>
          )}
          <Link href="/vendedor/clientes" className="font-bold text-accent">
            {sessao?.customer ? 'Trocar cliente' : 'Escolher cliente'}
          </Link>
        </p>
      ) : null}

      {erroSessao ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-control bg-danger-soft px-4 py-3 text-[13.5px] font-semibold text-danger">
          <span>{erroSessao}</span>
          <button
            type="button"
            onClick={recarregarSessao}
            className="underline hover:brightness-90"
          >
            Tentar novamente
          </button>
        </div>
      ) : null}

      <div className="mb-6">
        <StepperCheckout
          etapa={etapa}
          onIr={(prox) => {
            if (cart.itens.length === 0 && prox !== 'itens') {
              setErro('Inclua ao menos um item para avançar.');
              return;
            }
            setErro(null);
            setEtapa(prox);
          }}
        />
      </div>

      {erro ? (
        <p className="mb-4 rounded-control bg-danger-soft px-4 py-3 text-[13.5px] font-semibold text-danger">
          {erro}
        </p>
      ) : null}

      {conflito ? (
        <div
          role="alert"
          data-testid="conflito-checkout"
          className="mb-4 rounded-control border border-warn-line bg-warn-bg px-4 py-3 text-[13.5px] text-ink-2"
        >
          <p className="font-semibold text-danger">{conflito.mensagem}</p>
          {conflito.pagamentoPendente ? (
            <div className="mt-2 rounded-control border border-line bg-white px-3 py-2.5 text-[12.5px] text-ink-2">
              <p className="font-bold text-ink">
                Pagamento pendente ({ROTULO_MEIO_ONLINE[conflito.pagamentoPendente.metodo]}) ·{' '}
                {rotuloStatusMercadoPago(conflito.pagamentoPendente.status)}
              </p>
              {conflito.pagamentoPendente.pix?.qr_code ? (
                <p className="mt-1 break-all font-mono text-[11px] text-muted">
                  {conflito.pagamentoPendente.pix.qr_code}
                </p>
              ) : null}
              {conflito.pagamentoPendente.boleto?.linha_digitavel ? (
                <p className="mt-1 break-all font-mono text-[11px] text-muted">
                  {conflito.pagamentoPendente.boleto.linha_digitavel}
                </p>
              ) : null}
            </div>
          ) : null}
          {conflito.pagamentoPendente ||
          (!conflito.teste && conflito.nunota != null && conflito.nunota > 0) ? (
            <div className="mt-2.5 flex flex-wrap items-center gap-3">
              {conflito.pagamentoPendente ? (
                <button
                  type="button"
                  onClick={() =>
                    abrirPagamentoPendente(conflito.pagamentoPendente!, conflito.pedido)
                  }
                  className="inline-flex h-control-sm items-center rounded-control bg-accent px-3.5 text-[13px] font-extrabold text-white shadow-accent-sm hover:bg-accent-hover"
                >
                  Ver pagamento pendente
                </button>
              ) : null}
              {!conflito.teste && conflito.nunota != null && conflito.nunota > 0 ? (
                <Link
                  href={`/pedidos/${conflito.nunota}`}
                  className="inline-flex h-control-sm items-center rounded-control border border-line bg-white px-3.5 text-[13px] font-bold text-ink hover:bg-warm-2"
                >
                  Ver pedido {conflito.nunota}
                </Link>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {orcamentoSalvo ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-control border border-line bg-accent-soft px-4 py-3 text-[13.5px] text-ink-2">
          <span>
            Orçamento <strong className="text-ink">#{orcamentoSalvo.id}</strong> salvo (
            {formatBRL(orcamentoSalvo.valor_total)}).
          </span>
          <span className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() =>
                void compartilharOuBaixarOrcamento(
                  orcamentoSalvo.id,
                  orcamentoSalvo.cliente_nome,
                )
              }
              className="font-bold text-accent underline"
            >
              Compartilhar / Baixar PDF
            </button>
            <Link href="/vendedor/orcamentos" className="font-bold text-ink underline">
              Ver orçamentos
            </Link>
          </span>
        </div>
      ) : null}

      {avisos.length > 0 ? (
        <ul className="mb-4 space-y-1 rounded-control border border-warn-line bg-warn-bg px-4 py-3 text-[13.5px] text-ink-2">
          {/* Recados do ERP (crédito retido etc.) — não são erro de envio. */}
          {avisos.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      ) : null}

      {estouro != null && negociacao?.valor_maximo ? (
        <p className="mb-4 rounded-control border border-warn-line bg-warn-bg px-4 py-3 text-[13.5px] font-semibold text-warn">
          Com o preço ajustado o pedido fica em cerca de {formatBRL(estouro)}, acima
          do máximo da negociação ({formatBRL(negociacao.valor_maximo)}). O ERP
          recusa: baixe o preço ou troque a negociação.
        </p>
      ) : null}

      <div className="grid items-start gap-6 loja:grid-cols-[1fr_360px]">
        <div>
          {etapa === 'itens' ? (
            <EtapaItens
              itens={cart.itens}
              filial={filial}
              onQty={(codprod, qty) => void onQty(codprod, qty)}
              onUnidade={onUnidade}
              onRemove={(codprod) => void onRemove(codprod)}
              negociacao={negociacao}
              onPreco={vendedor ? onPreco : undefined}
            />
          ) : null}
          {/* Fica montado fora da etapa (só escondido): carrega o endereço do
              cadastro já de início, então pular direto para o pagamento
              continua enviando como antes. */}
          <section
            className={cn(
              'mb-4 rounded-card border border-line bg-card p-5 shadow-card',
              etapa !== 'transporte' && 'hidden',
            )}
          >
            <h2 className="mb-3 text-[15px] font-extrabold text-ink">Complemento</h2>
            <CamposComplemento
              codparc={codparc}
              principal={principal}
              onPrincipal={escolherPrincipal}
              aguarda={aguarda}
              onAguarda={setAguarda}
            />
          </section>
          <section
            className={cn(
              'mb-4 rounded-card border border-line bg-card p-5 shadow-card',
              etapa !== 'transporte' && 'hidden',
            )}
          >
            <h2 className="mb-3 text-[15px] font-extrabold text-ink">Entrega</h2>
            {principal ? (
              <p className="rounded-control-lg border border-line bg-warm-4 px-4 py-3 text-[13.5px] text-ink-2">
                {enderecoDoPrincipal(principal)}
                <span className="mt-0.5 block text-[12px] text-muted">
                  Herdado do pedido {principal.nunota}.
                </span>
              </p>
            ) : null}
            {/* Escondido, não desmontado: limpar o principal volta à escolha
                que já estava feita. */}
            <div className={cn(principal && 'hidden')}>
              <EnderecoEntregaPicker
                codparc={codparc}
                valor={endereco}
                onChange={escolherEndereco}
              />
            </div>
          </section>
          {etapa === 'transporte' ? (
            <div className="grid gap-4">
              {principal?.codparctransp != null ? (
                <section className="rounded-card border border-line bg-card p-5 shadow-card">
                  <h2 className="text-[15px] font-extrabold text-ink">Transportadora</h2>
                  <p className="mt-3 rounded-control-lg border border-line bg-warm-4 px-4 py-3 text-[14px] font-bold text-ink">
                    {principal.nometransp ?? `#${principal.codparctransp}`}
                    <span className="mt-0.5 block text-[12px] font-normal text-muted">
                      Herdada do pedido {principal.nunota}.
                    </span>
                  </p>
                </section>
              ) : (
                // `key` pela cidade: a lista da cidade anterior não pode
                // ficar clicável enquanto a nova carrega. Complemento sem
                // transportadora no principal escolhe pelas opções da cidade
                // do cliente, como antes (a resposta não traz codcid).
                <EtapaTransporte
                  key={principal ? 'principal' : (endereco?.codcid ?? 'sem-cidade')}
                  codparc={codparc}
                  codcid={!principal && endereco?.codcontato != null ? endereco.codcid : null}
                  bloqueio={
                    principal || endereco
                      ? null
                      : 'Defina a cidade e o endereço de entrega para ver as transportadoras.'
                  }
                  exigeEscolha={!principal && endereco?.codcontato != null}
                  total={cart.subtotal}
                  itens={itensFrete(cart.itens)}
                  valor={entrega}
                  onChange={setEntrega}
                />
              )}
            </div>
          ) : null}
          {etapa === 'pagamento' ? (
            <div className="grid gap-4">
              {principal ? (
                <section className="rounded-card border border-line bg-card p-5 shadow-card">
                  <h2 className="text-[15px] font-extrabold text-ink">Pagamento</h2>
                  <p className="mt-3 rounded-control-lg border border-line bg-warm-4 px-4 py-3 text-[14px] font-bold text-ink">
                    {principal.pagamento ?? `Negociação ${principal.codtipvenda}`}
                    <span className="mt-0.5 block text-[12px] font-normal text-muted">
                      Herdado do pedido {principal.nunota}.
                    </span>
                  </p>
                </section>
              ) : (
                <EtapaPagamento
                  negociacoes={negociacoes}
                  valor={codtipvenda}
                  onChange={setCodtipvenda}
                  erro={erroNegociacoes}
                  configMercadoPago={podePagarOnline ? configMp : null}
                  erroMercadoPago={podePagarOnline ? erroConfigMp : null}
                  onTentarMercadoPago={
                    podePagarOnline ? () => void carregarConfigMp() : undefined
                  }
                  meioOnline={podePagarOnline ? meioOnline : null}
                  onMeioOnline={
                    podePagarOnline
                      ? (novoMeio) => {
                          if (novoMeio === null) {
                            limparRascunhoTesteSeHouver();
                          }
                          setMeioOnline(novoMeio);
                          setErroCartao(null);
                          setErro(null);
                          setConflito(null);
                        }
                      : undefined
                  }
                  valorTotal={valorCartao}
                  valorEstimado={valorCartaoEstimado}
                  documentoCliente={detalhe?.customer?.cgc_cpf ?? null}
                  processandoCartao={enviando}
                  erroCartao={erroCartao}
                  onPagarCartao={
                    podePagarOnline
                      ? (cartao) => enviarPagamentoOnline('cartao', cartao)
                      : undefined
                  }
                  cartaoFormRef={cartaoFormRef}
                />
              )}
              <section className="rounded-card border border-line bg-card p-5 shadow-card">
                <CampoObservacao valor={observacao} onChange={setObservacao} />
              </section>
            </div>
          ) : null}
        </div>

        <ResumoPedido
          subtotal={cart.subtotal}
          entrega={entrega}
          disabled={bloquearEnvio}
          loading={enviando}
          label={labelAvancar}
          onAvancar={avancar}
          onOrcamento={vendedor ? () => void gerarOrcamento() : undefined}
          orcamentoDisabled={carregandoSessao || !!erroSessao || !codparc || cart.itens.length === 0}
          orcamentoLoading={gerandoOrcamento}
        />
      </div>
    </main>
  );
}

function mensagemDe(err: unknown): string {
  if (err instanceof ApiRequestError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Não foi possível concluir. Tente de novo.';
}

function mensagemConsultaDuplicado(err: unknown): string {
  if (err instanceof ApiRequestError) {
    const msg = err.message.trim();
    if (msg && msg !== 'Erro inesperado') return msg;
    return 'Não foi possível verificar o estado do pedido anterior. Tente novamente.';
  }
  if (err instanceof Error && err.message.trim()) {
    return err.message.trim();
  }
  return 'Não foi possível verificar o estado do pedido anterior. Tente novamente.';
}

function ehPagamentoMercadoPago(v: unknown): v is PagamentoMercadoPago {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const obj = v as Record<string, unknown>;
  return (
    (obj.metodo === 'cartao' || obj.metodo === 'pix' || obj.metodo === 'boleto') &&
    typeof obj.status === 'string' &&
    typeof obj.nunota === 'number'
  );
}

function lerRevisaoValida(valor: unknown): number | null {
  if (typeof valor !== 'number' || !Number.isFinite(valor)) return null;
  const inteira = Math.floor(valor);
  return inteira >= 1 ? inteira : null;
}

function lerNumeroValido(...candidatos: unknown[]): number | null {
  for (const c of candidatos) {
    if (typeof c === 'number' && Number.isFinite(c) && c !== 0) return c;
  }
  return null;
}

function extrairConflito409(
  err: ApiRequestError,
  pedidoFallback: Pedido | null,
  nunotaFallback: number | null,
): ConflitoCheckout {
  const details = err.details;
  const dataObj =
    details &&
    typeof details.data === 'object' &&
    details.data !== null &&
    !Array.isArray(details.data)
      ? (details.data as Record<string, unknown>)
      : null;

  const candidatosPagamento = [
    details?.pagamento_pendente,
    details?.pagamento,
    dataObj?.pagamento_pendente,
    dataObj?.pagamento,
    details,
  ];
  const pagamentoPendente =
    candidatosPagamento.find(ehPagamentoMercadoPago) ?? null;

  const nunotaConflito = lerNumeroValido(
    details?.nunota,
    dataObj?.nunota,
    pagamentoPendente?.nunota,
    pedidoFallback?.nunota,
    nunotaFallback,
  );

  const teste = ehPedidoTeste(
    {
      nunota: nunotaConflito,
      teste: Boolean(details?.teste ?? dataObj?.teste ?? pedidoFallback?.teste),
    },
    pagamentoPendente,
  );

  const mensagem =
    err.message.trim() && err.message !== 'Erro inesperado'
      ? err.message
      : 'Não foi possível concluir o pedido por conflito de estado. Verifique a situação do pedido.';

  return {
    mensagem,
    nunota: nunotaConflito,
    teste,
    pagamentoPendente,
    pedido: pedidoFallback,
  };
}

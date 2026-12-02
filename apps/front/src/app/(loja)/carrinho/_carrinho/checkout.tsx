'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowClockwise } from '@phosphor-icons/react';
import { apiClient } from '@/lib/api/client';
import { ApiRequestError } from '@/lib/api/unwrap';
import { quantidadeValida } from '@/lib/api/qty';
import { compartilharOuBaixarOrcamento } from '@/lib/orcamento-pdf';
import type {
  CobrancaPix,
  EnderecoEntrega,
  Negociacao,
  OrcamentoDetalhe,
  Pedido,
  PedidoPrincipal,
  OpcaoEntrega,
} from '@/lib/api/types';
import { useSession, useSessionDetalhe } from '@/features/auth/session-provider';
import { useCart } from '@/features/cart/cart-provider';
import { acimaDoMaximo, ajustavel } from '@/features/cart/preco-ajustado';
import { formatBRL } from '@/lib/api/money';
import { cn } from '@/lib/cn';
import { ehVendedor } from '@/features/auth/vendedor';
import { StepperCheckout, type EtapaCheckout } from './stepper';
import { EtapaItens } from './itens';
import { EtapaTransporte } from './transporte';
import { EnderecoEntregaPicker } from './endereco-entrega';
import { CamposComplemento, CampoObservacao, enderecoDoPrincipal } from './complemento';
import { EtapaPagamento } from './pagamento';
import { ResumoPedido } from './resumo';
import { ConfirmacaoPedido } from './confirmacao';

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
  const [avisos, setAvisos] = useState<string[]>([]);
  const [nunota, setNunota] = useState<number | null>(null);
  const [revisaoEnviada, setRevisaoEnviada] = useState<number | null>(null);
  const [codtipvendaEnviado, setCodtipvendaEnviado] = useState<number | null>(
    null,
  );
  const [seqPorProd, setSeqPorProd] = useState<Record<number, number>>({});
  // Unidade ou preço trocado depois do rascunho: só o POST refaz (PATCH não
  // troca nenhum dos dois).
  const [itemPendente, setItemPendente] = useState(false);
  const [confirmado, setConfirmado] = useState<Pedido | null>(null);
  const [pix, setPix] = useState<CobrancaPix | null>(null);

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

  useEffect(() => {
    void carregarNegociacoes();
  }, [carregarNegociacoes]);

  async function atualizar() {
    setErro(null);
    if (!detalhe) {
      recarregarSessao();
      return;
    }
    await carregarNegociacoes();
    if (nunota) {
      try {
        const pedido = await apiClient<Pedido>(`/orders/${nunota}`);
        if (pedido.avisos?.length) setAvisos(pedido.avisos);
      } catch (err) {
        setErro(mensagemDe(err));
      }
    }
  }

  function lembrarRascunho(
    pedido: Pedido,
    revisao: number,
    pagamento: number,
    transp: number | null,
    contato: number | null,
    nunotaPrincipal: number | null,
    aguardaComplemento: boolean,
    obs: string,
  ) {
    setNunota(pedido.nunota);
    setRevisaoEnviada(revisao);
    setCodtipvendaEnviado(pagamento);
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

  async function onQty(codprod: number, quantidade: number) {
    cart.setQty(codprod, quantidade);
    const seq = seqPorProd[codprod];
    if (!nunota || seq == null) return;
    try {
      await apiClient(`/orders/${nunota}/itens`, {
        method: 'PATCH',
        body: { sequencia: seq, quantidade },
      });
      setRevisaoEnviada(cart.revisao + 1);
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
    if (!nunota || seq == null) return;
    try {
      await apiClient(`/orders/${nunota}/itens/${seq}`, { method: 'DELETE' });
      setRevisaoEnviada(cart.revisao + 1);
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
    if (p) setCodtipvenda(p.codtipvenda);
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

  async function enviar() {
    if (carregandoSessao || codvend == null || codemp == null) {
      setErro('Aguarde o carregamento dos dados da sessão.');
      return;
    }
    if (!codparc) {
      setErro(
        vendedor
          ? 'Escolha o cliente antes de enviar o pedido.'
          : 'Sua sessão não tem cliente vinculado. Entre de novo.',
      );
      return;
    }
    if (!codtipvenda) {
      setErro('Escolha a condição de pagamento.');
      return;
    }
    const invalido = cart.itens.find(
      (it) => !quantidadeValida(it.quantidade, it.agrupamento_minimo),
    );
    if (invalido) {
      setErro(
        `A quantidade de ${invalido.descrprod ?? invalido.codprod} precisa ser múltiplo de ${invalido.agrupamento_minimo}. Fora disso o ERP recusa o pedido inteiro.`,
      );
      return;
    }
    const faltaEntrega = faltaNaEntrega();
    if (faltaEntrega) {
      setErro(faltaEntrega);
      return;
    }

    setEnviando(true);
    setErro(null);
    setAvisos([]);

    try {
      let pedido: Pedido;

      // Mesma revisão + mesmo frete/pagamento = reenvio de rede
      // (duplicado:true) ou só falta confirmar. Revisão maior refaz o
      // rascunho. Cabeçalho (tipfrete/codtipvenda) não tem PATCH — se
      // mudou depois do rascunho, mandamos revisão > da última, porque o
      // provider só incrementa revisão em add/remove/setQty.
      const codparctransp = entrega?.codparc ?? null;
      // Complemento: a API ignora o endereço e herda o do principal.
      const codcontato = principal ? null : (endereco?.codcontato ?? null);
      const nunotaPrincipal = principal?.nunota ?? null;
      const obs = observacao.trim();
      const headerMudou =
        codtipvenda !== codtipvendaEnviado ||
        codparctransp !== transpEnviada ||
        codcontato !== contatoEnviado ||
        nunotaPrincipal !== principalEnviado ||
        aguarda !== aguardaEnviado ||
        obs !== observacaoEnviada;
      const precisaGravar =
        nunota == null ||
        revisaoEnviada !== cart.revisao ||
        headerMudou ||
        itemPendente;

      if (precisaGravar) {
        let revisao = cart.revisao;
        if (revisaoEnviada != null && revisao <= revisaoEnviada) {
          revisao = revisaoEnviada + 1;
        }
        pedido = await apiClient<Pedido>('/orders', {
          method: 'POST',
          body: {
            uuid: cart.uuid,
            revisao,
            origem: vendedor ? 'vendedor' : 'empresa',
            codparc,
            codvend,
            codemp,
            codtipvenda,
            // O ERP decide CIF/FOB pela transportadora e o total; o valor
            // vai só como estimativa — a API grava o frete calculado.
            tipfrete: 'S',
            codparctransp: codparctransp ?? undefined,
            // Só endereço salvo; o do cadastro o ERP já usa sozinho.
            codcontato_entrega: codcontato ?? undefined,
            nunota_principal: nunotaPrincipal ?? undefined,
            aguarda_complemento: aguarda || undefined,
            observacao: obs || undefined,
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
          },
        });
        lembrarRascunho(
          pedido,
          revisao,
          codtipvenda,
          codparctransp,
          codcontato,
          nunotaPrincipal,
          aguarda,
          obs,
        );
      } else {
        pedido = await apiClient<Pedido>(`/orders/${nunota}`);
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
      setPix(enviado.pix ?? null);
      setConfirmado(final);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 409) {
        setErro(
          'Este pedido já está sendo enviado. Aguarde uns segundos e tente de novo.',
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
        <ConfirmacaoPedido pedido={confirmado} pix={pix} />
      </main>
    );
  }

  const titulo = nunota
    ? `Pedido ${nunota} (${cart.count})`
    : `Pedido (${cart.hydrated ? cart.count : 0})`;

  const labelAvancar =
    etapa === 'pagamento' ? 'Enviar pedido' : 'Avançar';

  const negociacao = negociacoes.find((n) => n.codtipvenda === codtipvenda) ?? null;
  const estouro = vendedor ? acimaDoMaximo(cart.itens, negociacao) : null;

  const bloquearEnvio =
    carregandoSessao || !!erroSessao || !codparc || (etapa === 'pagamento' && !codtipvenda);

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
          orcamentoDisabled={!codparc || cart.itens.length === 0}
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

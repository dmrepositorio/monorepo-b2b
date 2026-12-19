'use client';

import { useCallback, useEffect, useState } from 'react';
import { FilePdf, Trash, X } from '@phosphor-icons/react';
import { apiClient } from '@/lib/api/client';
import { ApiRequestError } from '@/lib/api/unwrap';
import { formatBRL } from '@/lib/api/money';
import { quantidadeValida } from '@/lib/api/qty';
import { compartilharOuBaixarOrcamento } from '@/lib/orcamento-pdf';
import type {
  ClienteSessao,
  CobrancaPix,
  EnderecoEntrega,
  Negociacao,
  OpcaoEntrega,
  OrcamentoDetalhe,
  Pedido,
  PedidoPrincipal,
  UsuarioSessao,
} from '@/lib/api/types';
import { useCart } from '@/features/cart/cart-provider';
import { CampoPrecoAjustado, acimaDoMaximo, ajustavel } from '@/features/cart/preco-ajustado';
import { QtyStepper } from '@/components/ui/QtyStepper';
import { SeletorUnidade } from '@/components/product/SeletorUnidade';
import { itensFrete, quemPaga } from '@/app/(loja)/carrinho/_carrinho/transporte';
import { EnderecoEntregaPicker } from '@/app/(loja)/carrinho/_carrinho/endereco-entrega';
import {
  CampoObservacao,
  CamposComplemento,
  enderecoDoPrincipal,
} from '@/app/(loja)/carrinho/_carrinho/complemento';
import { Combo } from './combo';

export type Enviado = { pedido: Pedido; pix: CobrancaPix | null };

/**
 * O pedido em montagem, sempre à vista: itens, entrega, pagamento, totais e
 * finalizar. Envio igual ao do carrinho — uuid + revisão (reenvio não
 * duplica), TOP do vendedor, enviado só como incluído.
 */
export function PedidoPdv({
  sessao,
  cliente,
  carregando = false,
  onEnviado,
  onOrcamento,
}: {
  sessao: UsuarioSessao;
  cliente: ClienteSessao | null;
  carregando?: boolean;
  onEnviado: (r: Enviado) => void;
  onOrcamento: (o: OrcamentoDetalhe) => void;
}) {
  const cart = useCart();
  const codparc = cliente?.codparc ?? null;
  const [negociacoes, setNegociacoes] = useState<Negociacao[]>([]);
  const [codtipvenda, setCodtipvenda] = useState<number | null>(null);
  const [opcoes, setOpcoes] = useState<OpcaoEntrega[]>([]);
  const [carregandoFrete, setCarregandoFrete] = useState(false);
  const [entrega, setEntrega] = useState<OpcaoEntrega | null>(null);
  const [endereco, setEndereco] = useState<EnderecoEntrega | null>(null);
  const [principal, setPrincipal] = useState<PedidoPrincipal | null>(null);
  const [principalInvalido, setPrincipalInvalido] = useState(false);
  const [aguarda, setAguarda] = useState(false);
  const [observacao, setObservacao] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [gerandoOrcamento, setGerandoOrcamento] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [ultimo, setUltimo] = useState<{ revisao: number; cab: string } | null>(null);

  useEffect(() => {
    apiClient<Negociacao[]>(`/negotiations?seller_id=${sessao.codvend}`)
      .then(setNegociacoes)
      .catch((err) => setErro(err instanceof Error ? err.message : 'Falha ao carregar pagamentos.'));
  }, [sessao.codvend]);

  // Frete depende da cidade de entrega e do total: refaz quando mudam.
  // Endereço do cadastro não manda cidade — a API usa a do cliente.
  // Complemento herda a transportadora do principal; se ele não tiver,
  // escolhe pelas opções sem cidade (a resposta não traz codcid).
  const subtotal = cart.subtotal;
  const temEndereco = principal ? principal.codparctransp == null : endereco != null;
  const codcidEntrega = !principal && endereco?.codcontato != null ? endereco.codcid : null;
  useEffect(() => {
    setEntrega(null);
    setOpcoes([]);
    setEndereco(null);
    setPrincipal(null);
    setPrincipalInvalido(false);
    setAguarda(false);
  }, [codparc]);
  // Outro principal = outra entrega herdada: a transportadora escolhida
  // antes deixa de valer. A forma de pagamento é a do principal (a API
  // garante).
  function escolherPrincipal(p: PedidoPrincipal | null, invalido: boolean) {
    if ((p?.nunota ?? null) !== (principal?.nunota ?? null)) {
      setEntrega(null);
      setOpcoes([]);
    }
    if (p) setCodtipvenda(p.codtipvenda);
    setPrincipal(p);
    setPrincipalInvalido(invalido);
  }
  // Trocar cidade/endereço muda quem atende: a escolhida deixa de valer.
  function escolherEndereco(novo: EnderecoEntrega | null) {
    setEndereco(novo);
    setEntrega(null);
    setOpcoes([]);
  }
  const itensDoFrete = itensFrete(cart.itens);
  useEffect(() => {
    if (!codparc || !temEndereco) return;
    let ativo = true;
    const id = setTimeout(async () => {
      setCarregandoFrete(true);
      try {
        const cid = codcidEntrega ? `&codcid=${codcidEntrega}` : '';
        const its = itensDoFrete ? `&itens=${encodeURIComponent(itensDoFrete)}` : '';
        const lista = await apiClient<OpcaoEntrega[]>(
          `/carriers/opcoes?codparc=${codparc}&total=${subtotal.toFixed(2)}${cid}${its}`,
        );
        if (!ativo) return;
        setOpcoes(lista);
        // Mantém a escolha com o frete recalculado.
        setEntrega((atual) => (atual ? lista.find((o) => o.codparc === atual.codparc) ?? null : null));
      } catch {
        if (ativo) setOpcoes([]);
      } finally {
        if (ativo) setCarregandoFrete(false);
      }
    }, 500);
    return () => {
      ativo = false;
      clearTimeout(id);
    };
  }, [codparc, temEndereco, codcidEntrega, subtotal, itensDoFrete]);

  const pagamento = negociacoes.find((n) => n.codtipvenda === codtipvenda) ?? null;
  // Frete só soma quando o cliente paga (FOB); CIF e retirada não.
  const frete = entrega?.cif_fob === 'F' ? entrega.vlrfrete : 0;
  const total = subtotal + frete;
  const invalidos = cart.itens.filter((i) => !quantidadeValida(i.quantidade, i.agrupamento_minimo));
  const estouro = acimaDoMaximo(cart.itens, pagamento);

  const finalizar = useCallback(async () => {
    if (carregando || enviando || gerandoOrcamento) return;
    setErro(null);
    if (!codparc) return setErro('Escolha o cliente.');
    if (cart.itens.length === 0) return setErro('Adicione ao menos um produto.');
    if (invalidos.length) return setErro('Há quantidade fora do agrupamento mínimo.');
    if (!codtipvenda) return setErro('Escolha a forma de pagamento.');
    if (principalInvalido) {
      return setErro('Corrija o Nº do pedido principal (ou limpe o campo) para continuar.');
    }
    // Complemento herda entrega e transportadora do principal: a API resolve.
    if (!principal) {
      if (!endereco) return setErro('Defina a cidade e o endereço de entrega.');
      // Endereço salvo: a API exige transportadora escolhida para a cidade dele.
      if (endereco.codcontato != null && !entrega) {
        return setErro('Escolha a transportadora para a cidade do endereço de entrega.');
      }
    }
    // Complemento: a API ignora o endereço e herda o do principal.
    const codcontato = principal ? null : (endereco?.codcontato ?? null);

    setEnviando(true);
    try {
      // Mesma revisão com outro cabeçalho devolveria o rascunho antigo:
      // pagamento ou entrega mudou depois de uma tentativa, sobe a revisão.
      const obs = observacao.trim();
      const cab = `${codtipvenda}:${entrega?.codparc ?? ''}:${codcontato ?? ''}:${principal?.nunota ?? ''}:${aguarda}:${obs}`;
      let revisao = cart.revisao;
      if (ultimo && revisao <= ultimo.revisao && ultimo.cab !== cab) revisao = ultimo.revisao + 1;

      const pedido = await apiClient<Pedido>('/orders', {
        method: 'POST',
        body: {
          uuid: cart.uuid,
          revisao,
          origem: 'vendedor',
          codparc,
          codvend: sessao.codvend,
          codemp: sessao.empresa.codemp,
          codtipvenda,
          tipfrete: 'S',
          codparctransp: entrega?.codparc ?? undefined,
          // Só endereço salvo; o do cadastro o ERP já usa sozinho.
          codcontato_entrega: codcontato ?? undefined,
          nunota_principal: principal?.nunota ?? undefined,
          aguarda_complemento: aguarda || undefined,
          observacao: obs || undefined,
          vlrfrete: entrega?.vlrfrete || undefined,
          // Carrinho antigo (sem `unidades`) vai sem codvol: a API usa a padrão.
          itens: cart.itens.map((i) => ({
            codprod: i.codprod,
            quantidade: i.quantidade,
            codvol: i.unidades ? (i.unidade ?? undefined) : undefined,
            // Na unidade da linha; produto em promoção não aceita.
            preco_ajustado: ajustavel(i) ? (i.preco_ajustado ?? undefined) : undefined,
          })),
        },
      });
      setUltimo({ revisao, cab });

      // Pedido de vendedor (1008): o confirmar só tira a marca de rascunho —
      // fica incluído, quem confirma é o ERP. Sem confirmação não há Pix.
      const enviado = await apiClient<Pedido>(`/orders/${pedido.nunota}/confirmar`, { method: 'POST' });

      onEnviado({
        pedido: {
          ...enviado,
          // Os do POST (desconto que vai para liberação) somam aos do confirmar.
          avisos: [...(pedido.avisos ?? []), ...(enviado.avisos ?? [])],
          bloqueado: enviado.bloqueado ?? pedido.bloqueado,
        },
        pix: enviado.pix ?? null,
      });
      cart.clear();
      setEntrega(null);
      setUltimo(null);
      // Principal e "aguarda" são deste pedido; o próximo começa sem.
      setPrincipal(null);
      setPrincipalInvalido(false);
      setAguarda(false);
      setObservacao('');
    } catch (err) {
      setErro(
        err instanceof ApiRequestError && err.status === 409
          ? 'Este pedido já está sendo enviado. Aguarde uns segundos e tente de novo.'
          : err instanceof Error
            ? err.message
            : 'Não foi possível enviar o pedido.',
      );
    } finally {
      setEnviando(false);
    }
  }, [
    carregando,
    enviando,
    gerandoOrcamento,
    codparc,
    cart,
    invalidos.length,
    codtipvenda,
    endereco,
    entrega,
    principal,
    principalInvalido,
    aguarda,
    observacao,
    ultimo,
    sessao,
    onEnviado,
  ]);

  const gerarOrcamento = useCallback(async () => {
    if (carregando || enviando || gerandoOrcamento) return;
    setErro(null);
    if (!codparc) return setErro('Escolha o cliente.');
    if (cart.itens.length === 0) return setErro('Adicione ao menos um produto.');

    setGerandoOrcamento(true);
    try {
      const codcontato = principal ? null : (endereco?.codcontato ?? null);
      const obs = observacao.trim();
      const orcamento = await apiClient<OrcamentoDetalhe>('/orcamentos', {
        method: 'POST',
        body: {
          codparc,
          codemp: sessao.empresa.codemp,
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
            preco_ajustado: ajustavel(i) ? (i.preco_ajustado ?? undefined) : undefined,
          })),
        },
      });
      await compartilharOuBaixarOrcamento(orcamento.id, orcamento.cliente_nome);
      onOrcamento(orcamento);
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível gerar o orçamento.');
    } finally {
      setGerandoOrcamento(false);
    }
  }, [
    carregando,
    enviando,
    gerandoOrcamento,
    codparc,
    cart.itens,
    principal,
    endereco,
    observacao,
    sessao.empresa.codemp,
    codtipvenda,
    entrega,
    onOrcamento,
  ]);

  // F2 finaliza de qualquer lugar da tela, como em PDV.
  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      if (e.key === 'F2') {
        e.preventDefault();
        if (!carregando && !enviando && !gerandoOrcamento) void finalizar();
      }
    }
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [finalizar, carregando, enviando, gerandoOrcamento]);

  return (
    <section className="flex flex-col rounded-card border border-line bg-card loja:max-h-[calc(100vh-120px)]">
      <header className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 className="text-[15px] font-extrabold text-ink">
          Pedido <span className="text-muted">({cart.count} {cart.count === 1 ? 'item' : 'itens'})</span>
        </h2>
        {cart.count > 0 ? (
          <button
            type="button"
            onClick={() => confirm('Esvaziar o pedido?') && cart.clear()}
            className="inline-flex items-center gap-1 text-[12.5px] font-bold text-muted hover:text-danger"
          >
            <Trash size={14} /> Limpar
          </button>
        ) : null}
      </header>

      {/* Itens e campos rolam juntos: com a lista rolando sozinha, os campos
          de baixo a espremiam até sobrar uma faixa de 80px com muitos itens. */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ul>
          {cart.itens.length === 0 ? (
            <li className="px-4 py-6 text-center text-[13px] text-muted">
              Busque um produto e tecle Enter na quantidade.
            </li>
          ) : (
            cart.itens.map((i) => (
              <li key={i.codprod} className="border-b border-line-soft px-4 py-2.5 last:border-b-0">
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 text-[12.5px] font-semibold leading-snug text-ink">
                    <span className="font-mono text-accent">{i.codprod}</span> {i.descrprod}
                  </p>
                  <button
                    type="button"
                    aria-label="Tirar do pedido"
                    onClick={() => cart.remove(i.codprod)}
                    className="shrink-0 text-muted hover:text-danger"
                  >
                    <X size={15} />
                  </button>
                </div>
                <SeletorUnidade
                  unidades={i.unidades}
                  valor={i.unidade}
                  onChange={(codvol) => cart.setUnidade(i.codprod, codvol)}
                  className="mt-1.5"
                />
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <QtyStepper
                    size="row"
                    editavel
                    value={i.quantidade}
                    agrupamentoMinimo={i.agrupamento_minimo}
                    onChange={(q) => cart.setQty(i.codprod, q)}
                  />
                  {i.unidade ? <span className="text-[12px] font-bold text-ink-2">{i.unidade}</span> : null}
                  <span className="ml-auto text-right text-[12px] text-muted">
                    {i.preco_original != null ? (
                      <s className="mr-1">{formatBRL(i.preco_original)}</s>
                    ) : null}
                    {formatBRL(i.preco ?? 0)} ×{' '}
                    <strong className="text-[13.5px] text-ink">
                      {formatBRL(((ajustavel(i) ? i.preco_ajustado : null) ?? i.preco ?? 0) * i.quantidade)}
                    </strong>
                  </span>
                </div>
                <CampoPrecoAjustado
                  item={i}
                  negociacao={pagamento}
                  onChange={(preco) => cart.setPreco(i.codprod, preco)}
                  className="mt-1.5 max-w-[260px]"
                />
              </li>
            ))
          )}
        </ul>

        <div className="grid gap-3 border-t border-line px-4 py-3">
          {/* `key` com o uuid: pedido enviado zera o número digitado. */}
          <CamposComplemento
            key={`${codparc ?? ''}:${cart.uuid}`}
            codparc={codparc}
            principal={principal}
            onPrincipal={escolherPrincipal}
            aguarda={aguarda}
            onAguarda={setAguarda}
          />

          <div>
            <p className="mb-1 text-[12px] font-bold text-ink-2">Entrega</p>
            {principal ? (
              <p className="rounded-control border border-line bg-warm-1 px-3 py-2 text-[12.5px] text-ink-2">
                {enderecoDoPrincipal(principal)}
                <span className="block text-[11.5px] text-muted">Herdado do pedido {principal.nunota}.</span>
              </p>
            ) : null}
            {/* Escondido, não desmontado: limpar o principal volta à escolha
                que já estava feita. */}
            <div className={principal ? 'hidden' : undefined}>
              <EnderecoEntregaPicker
                codparc={codparc}
                valor={endereco}
                onChange={escolherEndereco}
                carregando={carregando}
              />
            </div>
          </div>

          <div>
            <p className="mb-1 text-[12px] font-bold text-ink-2">Transportadora</p>
            {principal?.codparctransp != null ? (
              <p className="rounded-control border border-line bg-warm-1 px-3 py-2 text-[12.5px] font-bold text-ink">
                {principal.nometransp ?? `#${principal.codparctransp}`}
                <span className="block text-[11.5px] font-normal text-muted">
                  Herdada do pedido {principal.nunota}.
                </span>
              </p>
            ) : !temEndereco ? (
              <p className="rounded-control border border-line bg-warm-1 px-3 py-2 text-[12.5px] text-muted">
                {codparc
                  ? 'Defina a cidade e o endereço de entrega para escolher a transportadora.'
                  : 'Escolha o cliente.'}
              </p>
            ) : (
              <Combo
                itens={opcoes}
                chave={(o) => o.codparc}
                texto={(o) => `${o.codparc} ${o.nome} ${o.descricao ?? ''}`}
                carregando={carregandoFrete}
                selecionado={
                  entrega
                    ? `${entrega.nome} — ${entrega.vlrfrete > 0 ? formatBRL(entrega.vlrfrete) : 'sem frete'}`
                    : null
                }
                onEscolher={setEntrega}
                onLimpar={() => setEntrega(null)}
                placeholder={
                  !principal && endereco?.codcontato != null
                    ? 'Escolha a transportadora (nome ou código)'
                    : 'Transportadora do cadastro (ou busque nome/código)'
                }
                vazio="Nenhuma transportadora para a cidade de entrega."
                render={(o) => (
                  <span className="flex items-center justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block truncate text-[13.5px] font-bold text-ink">
                        {o.nome}
                        {o.padrao ? <span className="ml-1.5 text-[10.5px] font-extrabold text-muted">CADASTRO</span> : null}
                      </span>
                      <span className="block truncate text-[11.5px] text-muted">
                        <span className="font-mono">#{o.codparc}</span> · {quemPaga(o)}
                      </span>
                    </span>
                    <span className="shrink-0 text-[13px] font-bold text-ink">
                      {o.vlrfrete > 0 ? formatBRL(o.vlrfrete) : 'Sem frete'}
                    </span>
                  </span>
                )}
              />
            )}
            {entrega ? <p className="mt-1 text-[11.5px] text-muted">{quemPaga(entrega)}</p> : null}
          </div>

          <div>
            <p className="mb-1 text-[12px] font-bold text-ink-2">Pagamento *</p>
            {principal ? (
              <p className="rounded-control border border-line bg-warm-1 px-3 py-2 text-[12.5px] font-bold text-ink">
                {principal.pagamento ?? `Negociação ${principal.codtipvenda}`}
                <span className="block text-[11.5px] font-normal text-muted">
                  Herdado do pedido {principal.nunota}.
                </span>
              </p>
            ) : (
              <Combo
                itens={negociacoes}
                chave={(n) => n.codtipvenda}
                texto={(n) => `${n.codtipvenda} ${n.descricao}`}
                selecionado={pagamento ? pagamento.descricao : null}
                onEscolher={(n) => setCodtipvenda(n.codtipvenda)}
                onLimpar={() => setCodtipvenda(null)}
                placeholder="Forma de pagamento (nome ou código)"
                render={(n) => (
                  <span className="flex items-center justify-between gap-3">
                    <span className="truncate text-[13.5px] font-bold text-ink">{n.descricao}</span>
                    <span className="shrink-0 text-[11px] font-extrabold text-muted">
                      {n.pix ? 'PIX · ' : ''}
                      {n.do_vendedor ? 'USADA · ' : ''}#{n.codtipvenda}
                    </span>
                  </span>
                )}
              />
            )}
          </div>

          <CampoObservacao valor={observacao} onChange={setObservacao} linhas={2} />
        </div>
      </div>

      <footer className="border-t border-line px-4 py-3">
        <div className="flex justify-between text-[13px] text-muted">
          <span>Itens</span>
          <span>{formatBRL(subtotal)}</span>
        </div>
        <div className="flex justify-between text-[13px] text-muted">
          <span>Frete {entrega && entrega.cif_fob !== 'F' ? '(não cobrado)' : ''}</span>
          <span>{formatBRL(frete)}</span>
        </div>
        <div className="mt-1 flex justify-between text-[18px] font-extrabold text-ink">
          <span>Total</span>
          <span>{formatBRL(total)}</span>
        </div>
        {estouro != null && pagamento?.valor_maximo ? (
          <p className="mt-2 rounded-control border border-warn-line bg-warn-bg px-3 py-2 text-[12.5px] font-semibold text-warn">
            Com o preço ajustado o pedido fica em cerca de {formatBRL(estouro)}, acima do máximo da
            negociação ({formatBRL(pagamento.valor_maximo)}). O ERP recusa: baixe o preço ou troque a
            negociação.
          </p>
        ) : null}
        {erro ? (
          <p className="mt-2 rounded-control bg-danger-soft px-3 py-2 text-[12.5px] font-semibold text-danger">{erro}</p>
        ) : null}
        <div className="mt-3 grid gap-2">
          <button
            type="button"
            onClick={() => void finalizar()}
            disabled={carregando || enviando || gerandoOrcamento}
            className="flex h-control-lg w-full items-center justify-center rounded-control bg-accent text-[15px] font-extrabold text-white shadow-accent-sm transition hover:brightness-95 disabled:opacity-60"
          >
            {enviando ? 'Enviando…' : 'Finalizar pedido (F2)'}
          </button>
          <button
            type="button"
            onClick={() => void gerarOrcamento()}
            disabled={carregando || enviando || gerandoOrcamento}
            className="flex h-control w-full items-center justify-center gap-2 rounded-control border border-accent bg-card text-[14px] font-extrabold text-accent transition hover:bg-accent-soft disabled:opacity-60"
          >
            <FilePdf size={18} weight="bold" />
            {gerandoOrcamento ? 'Gerando orçamento…' : 'Orçamento'}
          </button>
        </div>
      </footer>
    </section>
  );
}

'use client';

import { useMemo, useState, type RefObject } from 'react';
import { Barcode, CreditCard, MagnifyingGlass, QrCode } from '@phosphor-icons/react';
import type {
  ConfigMercadoPago,
  MeioPagamentoOnline,
  Negociacao,
  PagamentoMercadoPagoCartaoPayload,
} from '@/lib/api/types';
import { cn } from '@/lib/cn';
import { FaixaPedidoTeste } from './faixa-teste-mp';
import { FormularioCartaoMercadoPago } from './pagamento-cartao';

type OpcaoOnline = {
  id: MeioPagamentoOnline;
  titulo: string;
  descricao: string;
  icone: typeof CreditCard;
};

const OPCOES_ONLINE: OpcaoOnline[] = [
  {
    id: 'cartao',
    titulo: 'Cartão de crédito',
    descricao: 'Aprovação na hora com parcelamento pelo Mercado Pago',
    icone: CreditCard,
  },
  {
    id: 'pix',
    titulo: 'Pix',
    descricao: 'QR Code e copia e cola com confirmação automática',
    icone: QrCode,
  },
  {
    id: 'boleto',
    titulo: 'Boleto bancário',
    descricao: 'Pedido confirmado após a compensação do boleto',
    icone: Barcode,
  },
];

/** Retorna os meios online efetivamente disponíveis a partir da config da API (PR #93). */
export function meiosOnlineDisponiveis(
  config: ConfigMercadoPago | null | undefined,
): MeioPagamentoOnline[] {
  if (!config?.meios) return [];
  const lista: MeioPagamentoOnline[] = [];
  if (config.meios.cartao && Boolean(config.public_key?.trim())) {
    lista.push('cartao');
  }
  if (config.meios.pix) {
    lista.push('pix');
  }
  if (config.meios.boleto) {
    lista.push('boleto');
  }
  return lista;
}

/**
 * Etapa 3: condição de pagamento (codtipvenda do ERP) e, quando habilitado
 * para empresa com CNPJ, opções de pagamento online via Mercado Pago.
 */
export function EtapaPagamento({
  negociacoes,
  valor,
  onChange,
  erro,
  configMercadoPago,
  erroMercadoPago,
  onTentarMercadoPago,
  meioOnline,
  onMeioOnline,
  valorTotal,
  valorEstimado,
  documentoCliente,
  processandoCartao,
  erroCartao,
  onPagarCartao,
  cartaoFormRef,
}: {
  negociacoes: Negociacao[];
  valor: number | null;
  onChange: (codtipvenda: number) => void;
  erro?: string | null;
  configMercadoPago?: ConfigMercadoPago | null;
  erroMercadoPago?: string | null;
  onTentarMercadoPago?: () => void;
  meioOnline?: MeioPagamentoOnline | null;
  onMeioOnline?: (meio: MeioPagamentoOnline | null) => void;
  valorTotal?: number;
  valorEstimado?: boolean;
  documentoCliente?: string | null;
  processandoCartao?: boolean;
  erroCartao?: string | null;
  onPagarCartao?: (cartao: PagamentoMercadoPagoCartaoPayload) => Promise<void>;
  cartaoFormRef?: RefObject<HTMLFormElement | null>;
}) {
  const [q, setQ] = useState('');
  const meios = useMemo(
    () => meiosOnlineDisponiveis(configMercadoPago),
    [configMercadoPago],
  );
  const temPagamentoOnline = meios.length > 0 && Boolean(onMeioOnline);

  // São todas as ativas do ERP (~500): sem filtro ninguém acha a dele.
  const visiveis = useMemo(() => {
    const termos = q
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .split(/\s+/)
      .filter(Boolean);
    if (termos.length === 0) return negociacoes;
    return negociacoes.filter((n) => {
      const texto = `${n.codtipvenda} ${n.descricao}`
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase();
      return termos.every((t) => texto.includes(t));
    });
  }, [negociacoes, q]);

  const opcoesOnlineVisiveis = OPCOES_ONLINE.filter((op) => meios.includes(op.id));

  return (
    <div className="grid gap-4">
      {erroMercadoPago ? (
        <section
          aria-label="Aviso de pagamento online"
          className="rounded-card border border-warn-line bg-warn-bg px-5 py-4 text-[13px] text-ink-2"
        >
          <p className="font-semibold text-ink">
            Não foi possível carregar as opções de pagamento online agora.
          </p>
          <p className="mt-1 text-muted">
            Você pode tentar novamente ou escolher uma condição de pagamento abaixo.
          </p>
          {onTentarMercadoPago ? (
            <button
              type="button"
              onClick={onTentarMercadoPago}
              className="mt-2 text-[12.5px] font-bold text-accent underline"
            >
              Tentar carregar pagamento online
            </button>
          ) : null}
        </section>
      ) : null}

      {temPagamentoOnline ? (
        <section
          aria-label="Pagamento online pelo Mercado Pago"
          className="rounded-card border border-line bg-card p-5 shadow-card"
        >
          {configMercadoPago?.teste === true ? (
            <FaixaPedidoTeste className="mb-4" />
          ) : null}

          <h2 className="text-[15px] font-extrabold text-ink">
            Pagamento online (Mercado Pago)
          </h2>
          <p className="mt-1 text-[13px] text-muted">
            {configMercadoPago?.teste === true
              ? 'Modo teste ativo: o pagamento é simulado no ambiente de teste do Mercado Pago e o pedido não entra no ERP.'
              : 'Pague direto por aqui. O pedido nasce como rascunho e é confirmado automaticamente assim que o pagamento for aprovado.'}
          </p>

          <ul className="mt-4 grid gap-2 sm:grid-cols-3">
            {opcoesOnlineVisiveis.map((op) => {
              const Icone = op.icone;
              const ativo = meioOnline === op.id;
              return (
                <li key={op.id}>
                  <button
                    type="button"
                    aria-pressed={ativo}
                    onClick={() => onMeioOnline?.(op.id)}
                    className={cn(
                      'flex h-full w-full flex-col items-start gap-1.5 rounded-control-lg border px-4 py-3 text-left transition',
                      ativo
                        ? 'border-accent bg-accent-soft'
                        : 'border-line bg-warm-4 hover:border-line-strong',
                    )}
                  >
                    <span className="flex items-center gap-2 text-[14px] font-extrabold text-ink">
                      <Icone size={18} weight="bold" className="text-accent" />
                      {op.titulo}
                    </span>
                    <span className="text-[12px] leading-snug text-muted">
                      {op.descricao}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          {meioOnline === 'cartao' && configMercadoPago?.public_key && onPagarCartao ? (
            <FormularioCartaoMercadoPago
              publicKey={configMercadoPago.public_key}
              valor={valorTotal ?? 0}
              valorEstimado={valorEstimado}
              documentoInicial={documentoCliente}
              processando={Boolean(processandoCartao)}
              erroExterno={erroCartao}
              onSubmit={onPagarCartao}
              formRef={cartaoFormRef}
            />
          ) : null}

          {meioOnline === 'pix' ? (
            <p className="mt-4 rounded-control border border-line bg-warm-4 px-4 py-3 text-[13px] text-ink-2">
              Ao continuar, geramos o QR Code e o código copia e cola do Pix. O pedido
              é confirmado automaticamente assim que você pagar.
            </p>
          ) : null}

          {meioOnline === 'boleto' ? (
            <p className="mt-4 rounded-control border border-warn-line bg-warn-bg px-4 py-3 text-[13px] text-ink-2">
              Ao continuar, geramos o boleto bancário. O pedido fica{' '}
              <strong>aguardando pagamento</strong> e só é confirmado depois que o
              boleto for pago.
            </p>
          ) : null}
        </section>
      ) : null}

      <section className="rounded-card border border-line bg-card p-5 shadow-card">
        <h2 className="text-[15px] font-extrabold text-ink">
          {temPagamentoOnline ? 'Outras condições de pagamento' : 'Pagamento'}
        </h2>
        <p className="mt-1 text-[13px] text-muted">
          {temPagamentoOnline
            ? 'Prefere pagar pela negociação do seu cadastro? Escolha uma condição abaixo.'
            : 'Condição de pagamento (codtipvenda). Sem esta escolha o pedido não sobe.'}
        </p>

        {erro ? (
          <p className="mt-4 rounded-control bg-danger-soft px-3 py-2 text-[13px] font-semibold text-danger">
            {erro}
          </p>
        ) : null}

        {negociacoes.length === 0 && !erro ? (
          <p className="mt-4 text-[13px] text-muted">
            Nenhuma condição disponível para este vendedor. Tente atualizar.
          </p>
        ) : (
          <>
            <label className="relative mt-4 block">
              <MagnifyingGlass
                size={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Buscar condição (ex.: pix, 28 dias, boleto)"
                className="h-11 w-full rounded-control border border-line bg-white pl-9 pr-3 text-[13px] text-ink outline-none placeholder:text-muted-3 focus:border-accent"
              />
            </label>
            {visiveis.length === 0 ? (
              <p className="mt-4 text-[13px] text-muted">Nenhuma condição com esse termo.</p>
            ) : null}
            <ul className="mt-3 grid max-h-[420px] gap-2 overflow-y-auto pr-1">
              {visiveis.map((n) => {
                const ativa = !meioOnline && valor === n.codtipvenda;
                return (
                  <li key={n.codtipvenda}>
                    <button
                      type="button"
                      onClick={() => {
                        onMeioOnline?.(null);
                        onChange(n.codtipvenda);
                      }}
                      className={cn(
                        'flex w-full items-center justify-between gap-3 rounded-control-lg border px-4 py-3 text-left transition',
                        ativa
                          ? 'border-accent bg-accent-soft'
                          : 'border-line bg-warm-4 hover:border-line-strong',
                      )}
                    >
                      <span className="text-[14px] font-bold text-ink">
                        {n.descricao || `Negociação ${n.codtipvenda}`}
                      </span>
                      {n.pix ? (
                        <span className="shrink-0 rounded-pill bg-accent-soft px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-accent">
                          Pix
                        </span>
                      ) : n.do_vendedor ? (
                        <span className="shrink-0 rounded-pill bg-warm-3 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-muted">
                          Mais usada
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}

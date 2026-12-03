'use client';

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type RefObject,
} from 'react';
import { CreditCard, LockSimple } from '@phosphor-icons/react';
import type { PagamentoMercadoPagoCartaoPayload } from '@/lib/api/types';
import { formatBRL } from '@/lib/api/money';
import {
  carregarMercadoPagoSdk,
  type MercadoPagoIdentificationType,
  type MercadoPagoInstance,
  type MercadoPagoIssuer,
  type MercadoPagoPayerCost,
  type MercadoPagoSecureField,
} from '@/lib/mercadopago/sdk';

const ESTILO_CAMPO_MP = {
  fontSize: '14px',
  color: '#1A1D23',
  placeholderColor: '#9AA0A8',
};

const DOCUMENTOS_PADRAO: MercadoPagoIdentificationType[] = [
  { id: 'CNPJ', name: 'CNPJ' },
  { id: 'CPF', name: 'CPF' },
];

function soDigitos(v: string): string {
  return v.replace(/\D/g, '');
}

function tipoDocumentoInicial(doc: string | null | undefined): string {
  const digitos = soDigitos(doc ?? '');
  return digitos.length === 11 ? 'CPF' : 'CNPJ';
}

export function FormularioCartaoMercadoPago({
  publicKey,
  valor,
  valorEstimado = true,
  documentoInicial,
  processando,
  erroExterno,
  onSubmit,
  formRef,
}: {
  publicKey: string;
  valor: number;
  /** Verdadeiro quando `valor` vem de subtotal + frete FOB e não de `pedido.valor` da API. */
  valorEstimado?: boolean;
  documentoInicial?: string | null;
  processando: boolean;
  erroExterno?: string | null;
  onSubmit: (cartao: PagamentoMercadoPagoCartaoPayload) => Promise<void>;
  formRef?: RefObject<HTMLFormElement | null>;
}) {
  const uid = useId().replace(/:/g, '');
  const idNumero = `mp-card-number-${uid}`;
  const idValidade = `mp-expiration-date-${uid}`;
  const idCvv = `mp-security-code-${uid}`;
  const idParcelas = `mp-installments-${uid}`;

  const mpRef = useRef<MercadoPagoInstance | null>(null);
  const binRef = useRef<string>('');
  const valorRef = useRef<number>(valor);
  valorRef.current = valor;

  const [carregandoSdk, setCarregandoSdk] = useState(true);
  const [erroSdk, setErroSdk] = useState<string | null>(null);
  const [erroLocal, setErroLocal] = useState<string | null>(null);
  const [tokenizando, setTokenizando] = useState(false);

  const [titular, setTitular] = useState('');
  const [tiposDoc, setTiposDoc] = useState<MercadoPagoIdentificationType[]>(DOCUMENTOS_PADRAO);
  const [tipoDoc, setTipoDoc] = useState<string>(() => tipoDocumentoInicial(documentoInicial));
  const [numeroDoc, setNumeroDoc] = useState<string>(() => soDigitos(documentoInicial ?? ''));

  const [binAtual, setBinAtual] = useState('');
  const [paymentMethodId, setPaymentMethodId] = useState<string | null>(null);
  const [bandeiraNome, setBandeiraNome] = useState<string | null>(null);
  const [issuers, setIssuers] = useState<MercadoPagoIssuer[]>([]);
  const [issuerId, setIssuerId] = useState<string>('');
  const [parcelas, setParcelas] = useState<MercadoPagoPayerCost[]>([]);
  const [installments, setInstallments] = useState<number>(1);
  const [carregandoParcelas, setCarregandoParcelas] = useState(false);

  const valorFormatado = useMemo(() => {
    const seguro = Number.isFinite(valor) && valor > 0 ? valor : 1;
    return seguro.toFixed(2);
  }, [valor]);

  async function atualizarParcelas(mp: MercadoPagoInstance, bin: string, amountStr: string) {
    setCarregandoParcelas(true);
    try {
      const resp = await mp.getInstallments({
        amount: amountStr,
        bin,
        paymentTypeId: 'credit_card',
      });
      if (binRef.current !== bin) return;
      const primeiro = resp?.[0];
      const lista = primeiro?.payer_costs ?? [];
      setParcelas(lista);
      if (lista.length > 0) {
        setInstallments((atual) =>
          lista.some((p) => p.installments === atual) ? atual : lista[0].installments,
        );
      } else {
        setInstallments(1);
      }
      if (primeiro?.issuer?.id != null && !issuerId) {
        setIssuerId(String(primeiro.issuer.id));
      }
    } catch {
      if (binRef.current !== bin) return;
      setParcelas([]);
      setInstallments(1);
    } finally {
      if (binRef.current === bin) {
        setCarregandoParcelas(false);
      }
    }
  }

  // Monta os Secure Fields (iframes do MP) sob demanda — número, validade e CVV
  // nunca entram no DOM ou estado React desta aplicação.
  useEffect(() => {
    let ativo = true;
    const camposMontados: MercadoPagoSecureField[] = [];

    async function montar() {
      setCarregandoSdk(true);
      setErroSdk(null);
      try {
        const MercadoPago = await carregarMercadoPagoSdk();
        if (!ativo) return;

        const mp = new MercadoPago(publicKey, { locale: 'pt-BR' });
        mpRef.current = mp;

        const cardNumber = mp.fields
          .create('cardNumber', {
            placeholder: '0000 0000 0000 0000',
            style: ESTILO_CAMPO_MP,
          })
          .mount(idNumero);
        const expirationDate = mp.fields
          .create('expirationDate', {
            placeholder: 'MM/AA',
            style: ESTILO_CAMPO_MP,
          })
          .mount(idValidade);
        const securityCode = mp.fields
          .create('securityCode', {
            placeholder: 'CVV',
            style: ESTILO_CAMPO_MP,
          })
          .mount(idCvv);

        camposMontados.push(cardNumber, expirationDate, securityCode);

        cardNumber.on('binChange', async (data) => {
          if (!ativo) return;
          const bin = (data?.bin ?? '').trim();
          binRef.current = bin;
          setBinAtual(bin);
          setErroLocal(null);

          if (!bin || bin.length < 6) {
            setPaymentMethodId(null);
            setBandeiraNome(null);
            setIssuers([]);
            setIssuerId('');
            setParcelas([]);
            setInstallments(1);
            return;
          }

          try {
            const { results } = await mp.getPaymentMethods({ bin });
            if (!ativo || binRef.current !== bin) return;
            const metodo = results?.[0];
            if (!metodo) {
              setPaymentMethodId(null);
              setBandeiraNome(null);
              setParcelas([]);
              return;
            }

            setPaymentMethodId(metodo.id);
            setBandeiraNome(metodo.name ?? metodo.id);

            const secLen = metodo.settings?.[0]?.security_code?.length;
            if (secLen && securityCode.update) {
              securityCode.update({ length: secLen });
            }

            if (metodo.additional_info_needed?.includes('issuer_id')) {
              try {
                const emissores = await mp.getIssuers({
                  paymentMethodId: metodo.id,
                  bin,
                });
                if (!ativo || binRef.current !== bin) return;
                setIssuers(emissores ?? []);
                setIssuerId(emissores?.[0]?.id != null ? String(emissores[0].id) : '');
              } catch {
                if (!ativo || binRef.current !== bin) return;
                setIssuers([]);
                setIssuerId(metodo.issuer?.id != null ? String(metodo.issuer.id) : '');
              }
            } else {
              setIssuers([]);
              setIssuerId(metodo.issuer?.id != null ? String(metodo.issuer.id) : '');
            }

            const amountStr = (
              Number.isFinite(valorRef.current) && valorRef.current > 0
                ? valorRef.current
                : 1
            ).toFixed(2);
            await atualizarParcelas(mp, bin, amountStr);
          } catch {
            if (!ativo || binRef.current !== bin) return;
            setErroLocal(
              'Não foi possível identificar a bandeira do cartão. Confira o número ou tente novamente.',
            );
          }
        });

        mp.getIdentificationTypes()
          .then((lista) => {
            if (!ativo || !Array.isArray(lista) || lista.length === 0) return;
            setTiposDoc(lista);
          })
          .catch(() => {
            // Mantém CPF/CNPJ padrão se o endpoint auxiliar oscilar.
          });

        setCarregandoSdk(false);
      } catch (err) {
        if (!ativo) return;
        setCarregandoSdk(false);
        setErroSdk(
          err instanceof Error
            ? err.message
            : 'Não foi possível carregar o formulário de cartão. Tente novamente.',
        );
      }
    }

    void montar();

    return () => {
      ativo = false;
      mpRef.current = null;
      for (const campo of camposMontados) {
        try {
          campo.unmount();
        } catch {
          // Campo já desmontado.
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publicKey, idNumero, idValidade, idCvv]);

  // Atualiza parcelas quando o valor do pedido muda com o cartão já digitado.
  useEffect(() => {
    const mp = mpRef.current;
    if (!mp || !binAtual || binAtual.length < 6) return;
    void atualizarParcelas(mp, binAtual, valorFormatado);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valorFormatado]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (processando || tokenizando) return;
    setErroLocal(null);

    const mp = mpRef.current;
    if (!mp || carregandoSdk || erroSdk) {
      setErroLocal('Os campos seguros do cartão ainda não estão prontos. Tente novamente.');
      return;
    }

    const nomeLimpo = titular.trim();
    if (nomeLimpo.length < 2) {
      setErroLocal('Informe o nome impresso no cartão.');
      return;
    }

    const docLimpo = soDigitos(numeroDoc);
    if (docLimpo.length !== 11 && docLimpo.length !== 14) {
      setErroLocal('Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido do titular.');
      return;
    }

    if (!paymentMethodId) {
      setErroLocal('Digite o número completo do cartão para identificar a bandeira.');
      return;
    }

    setTokenizando(true);
    try {
      const tokenRes = await mp.fields.createCardToken({
        cardholderName: nomeLimpo,
        identificationType: tipoDoc,
        identificationNumber: docLimpo,
      });

      if (!tokenRes?.id) {
        setErroLocal('Não foi possível validar os dados do cartão. Confira e tente novamente.');
        return;
      }

      await onSubmit({
        token: tokenRes.id,
        payment_method_id: paymentMethodId,
        issuer_id: issuerId || undefined,
        installments,
      });
    } catch {
      setErroLocal(
        'Confira o número, a validade e o código de segurança do cartão e tente novamente.',
      );
    } finally {
      setTokenizando(false);
    }
  }

  const ocupado = processando || tokenizando;
  const mensagemErro = erroLocal ?? erroExterno ?? null;

  return (
    <form
      ref={formRef}
      onSubmit={(e) => void handleSubmit(e)}
      className="mt-4 rounded-control-lg border border-line bg-warm-4 p-4"
      aria-label="Dados do cartão de crédito"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[13.5px] font-extrabold text-ink">
          <CreditCard size={18} weight="bold" className="text-accent" />
          <span>Dados do cartão</span>
          {bandeiraNome ? (
            <span className="rounded-pill bg-accent-soft px-2 py-0.5 text-[11px] font-bold uppercase text-accent">
              {bandeiraNome}
            </span>
          ) : null}
        </div>
        <span className="inline-flex items-center gap-1 text-[11.5px] text-muted">
          <LockSimple size={13} weight="bold" />
          Ambiente protegido pelo Mercado Pago
        </span>
      </div>

      {erroSdk ? (
        <p className="rounded-control bg-danger-soft px-3 py-2 text-[13px] font-semibold text-danger">
          {erroSdk}
        </p>
      ) : null}

      {carregandoSdk && !erroSdk ? (
        <p className="mb-3 text-[12.5px] text-muted">Carregando campos seguros do cartão…</p>
      ) : null}

      <div className="grid gap-3">
        <div>
          <span className="mb-1 block text-[12px] font-bold text-ink-2">
            Número do cartão
          </span>
          <div
            id={idNumero}
            data-testid="mp-secure-card-number"
            className="flex h-11 w-full items-center rounded-control border border-line bg-white px-3 focus-within:border-accent"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <span className="mb-1 block text-[12px] font-bold text-ink-2">Validade</span>
            <div
              id={idValidade}
              data-testid="mp-secure-expiration-date"
              className="flex h-11 w-full items-center rounded-control border border-line bg-white px-3 focus-within:border-accent"
            />
          </div>
          <div>
            <span className="mb-1 block text-[12px] font-bold text-ink-2">
              Código de segurança (CVV)
            </span>
            <div
              id={idCvv}
              data-testid="mp-secure-security-code"
              className="flex h-11 w-full items-center rounded-control border border-line bg-white px-3 focus-within:border-accent"
            />
          </div>
        </div>

        <label className="block">
          <span className="mb-1 block text-[12px] font-bold text-ink-2">
            Nome impresso no cartão
          </span>
          <input
            type="text"
            value={titular}
            disabled={ocupado}
            onChange={(e) => {
              setTitular(e.target.value);
              setErroLocal(null);
            }}
            placeholder="Como aparece no cartão"
            autoComplete="cc-name"
            className="h-11 w-full rounded-control border border-line bg-white px-3 text-[13.5px] text-ink outline-none placeholder:text-muted-3 focus:border-accent disabled:opacity-60"
          />
        </label>

        <div className="grid gap-3 sm:grid-cols-[120px_1fr]">
          <label className="block">
            <span className="mb-1 block text-[12px] font-bold text-ink-2">Documento</span>
            <select
              value={tipoDoc}
              disabled={ocupado}
              onChange={(e) => setTipoDoc(e.target.value)}
              className="h-11 w-full rounded-control border border-line bg-white px-3 text-[13.5px] text-ink outline-none focus:border-accent disabled:opacity-60"
            >
              {tiposDoc.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-[12px] font-bold text-ink-2">
              Número do documento do titular
            </span>
            <input
              type="text"
              inputMode="numeric"
              value={numeroDoc}
              disabled={ocupado}
              onChange={(e) => {
                setNumeroDoc(soDigitos(e.target.value).slice(0, 14));
                setErroLocal(null);
              }}
              placeholder={tipoDoc === 'CPF' ? 'Somente números do CPF' : 'Somente números do CNPJ'}
              className="h-11 w-full rounded-control border border-line bg-white px-3 text-[13.5px] text-ink outline-none placeholder:text-muted-3 focus:border-accent disabled:opacity-60"
            />
          </label>
        </div>

        {issuers.length > 1 ? (
          <label className="block">
            <span className="mb-1 block text-[12px] font-bold text-ink-2">Banco emissor</span>
            <select
              value={issuerId}
              disabled={ocupado}
              onChange={(e) => setIssuerId(e.target.value)}
              className="h-11 w-full rounded-control border border-line bg-white px-3 text-[13.5px] text-ink outline-none focus:border-accent disabled:opacity-60"
            >
              {issuers.map((emissor) => (
                <option key={String(emissor.id)} value={String(emissor.id)}>
                  {emissor.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        <div>
          <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
            <label htmlFor={idParcelas} className="text-[12px] font-bold text-ink-2">
              Parcelas
            </label>
            {valorEstimado ? (
              <span className="text-[11.5px] font-semibold text-muted">
                valor estimado
              </span>
            ) : null}
          </div>
          <select
            id={idParcelas}
            value={installments}
            disabled={ocupado || carregandoParcelas || parcelas.length === 0}
            onChange={(e) => setInstallments(Number(e.target.value))}
            className="h-11 w-full rounded-control border border-line bg-white px-3 text-[13.5px] text-ink outline-none focus:border-accent disabled:opacity-60"
          >
            {parcelas.length === 0 ? (
              <option value={1}>
                {carregandoParcelas
                  ? 'Consultando parcelas…'
                  : 'Digite o número do cartão para ver as parcelas'}
              </option>
            ) : (
              parcelas.map((p) => (
                <option key={p.installments} value={p.installments}>
                  {p.recommended_message ??
                    `${p.installments}x de ${formatBRL(p.installment_amount ?? valor / p.installments)}`}
                </option>
              ))
            )}
          </select>
          <p className="mt-1 text-[11.5px] text-muted">
            {valorEstimado
              ? `Parcelas sobre valor estimado (${formatBRL(valor)}). O valor final cobrado pelo Mercado Pago segue o total calculado do pedido.`
              : `Parcelas calculadas sobre o valor do pedido (${formatBRL(valor)}).`}
          </p>
        </div>
      </div>

      {mensagemErro ? (
        <p
          role="alert"
          className="mt-3 rounded-control bg-danger-soft px-3 py-2 text-[13px] font-semibold text-danger"
        >
          {mensagemErro}
        </p>
      ) : null}

      <p className="mt-3 text-[11.5px] text-muted">
        O pedido só é confirmado depois que o pagamento for aprovado.
      </p>
    </form>
  );
}

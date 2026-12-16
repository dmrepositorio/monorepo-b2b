'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { EnvelopeSimple } from '@phosphor-icons/react';
import { apiClient } from '@/lib/api/client';
import { Campo } from './campo';
import { BotaoPrimario } from './botao';
import { campoErro, deApi } from './erros';

/** "Esqueci a senha" do vendedor: manda um link para o e-mail de login. */
export function FormSenhaVendedor() {
  const [email, setEmail] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const [geral, setGeral] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]> | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    setGeral(null);
    setFields(null);
    try {
      await apiClient('/gateway/senha/esqueci', { method: 'POST', body: { email: email.trim() } });
      setEnviado(true);
    } catch (err) {
      const { message, fields: mapa } = deApi(err);
      setFields(mapa);
      setGeral(mapa ? null : message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="rounded-card-lg bg-card p-6 text-ink shadow-float loja:p-8">
      <h1 className="text-[22px] font-extrabold">Redefinir senha do vendedor</h1>
      <p className="mt-1 mb-6 text-[13.5px] text-muted">
        Informe o e-mail que você usa para entrar. Enviamos um link para criar uma senha nova.
      </p>

      {enviado ? (
        <p className="rounded-control bg-accent-soft px-3 py-2 text-[13px] font-medium text-accent-ink">
          Se este e-mail tiver acesso de vendedor, o link chega em alguns minutos. Ele vale por 1
          hora. Olhe também a caixa de spam.
        </p>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <Campo
            label="E-mail"
            name="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            value={email}
            onChange={(ev) => setEmail(ev.target.value)}
            icon={<EnvelopeSimple size={18} />}
            error={campoErro(fields, 'email')}
            required
          />
          {geral ? (
            <p className="rounded-control bg-danger-soft px-3 py-2 text-[13px] font-medium text-danger">
              {geral}
            </p>
          ) : null}
          <BotaoPrimario disabled={enviando || !email.trim()}>
            {enviando ? 'Enviando…' : 'Enviar link'}
          </BotaoPrimario>
        </form>
      )}

      <p className="mt-4 text-right text-[13px]">
        <Link href="/entrar" className="text-muted hover:text-ink-2">
          Voltar ao login
        </Link>
      </p>
    </div>
  );
}

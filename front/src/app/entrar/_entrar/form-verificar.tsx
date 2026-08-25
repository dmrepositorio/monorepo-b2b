'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Buildings, LockKey } from '@phosphor-icons/react';
import { apiClient } from '@/lib/api/client';
import { Campo } from './campo';
import { BotaoPrimario } from './botao';
import { campoErro, deApi } from './erros';
import { mascaraCnpj, soDigitos } from './mascaras';

export function FormVerificar({ cnpjInicial }: { cnpjInicial: string }) {
  const router = useRouter();
  const [cnpj, setCnpj] = useState(cnpjInicial ? mascaraCnpj(cnpjInicial) : '');
  const [codigo, setCodigo] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [reenviando, setReenviando] = useState(false);
  const [geral, setGeral] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]> | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    setGeral(null);
    setOk(null);
    setFields(null);
    try {
      // String, não number: código com zero à esquerda (ex. 048213) é válido.
      await apiClient('/user/verify', {
        method: 'PUT',
        body: { cgc_cpf: soDigitos(cnpj), code: codigo },
      });
      router.push('/entrar');
    } catch (err) {
      const { message, fields: mapa } = deApi(err);
      setFields(mapa);
      setGeral(mapa ? null : message);
    } finally {
      setEnviando(false);
    }
  }

  async function reenviar() {
    const digits = soDigitos(cnpj);
    if (digits.length !== 14) {
      setGeral('Informe o CNPJ para reenviar o código.');
      return;
    }
    setReenviando(true);
    setGeral(null);
    setOk(null);
    try {
      await apiClient(`/user/regenerate/${digits}`, { method: 'PUT' });
      setOk('Código reenviado para o e-mail cadastrado.');
    } catch (err) {
      setGeral(deApi(err).message);
    } finally {
      setReenviando(false);
    }
  }

  return (
    <div className="rounded-card-lg bg-card p-6 text-ink shadow-float loja:p-8">
      <h1 className="text-[22px] font-extrabold">Verificar e-mail</h1>
      <p className="mt-1 mb-6 text-[13.5px] text-muted">
        Digite o código de 6 dígitos enviado por e-mail. Zeros à esquerda
        contam.
      </p>

      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <Campo
          label="CNPJ"
          name="cgc_cpf"
          inputMode="numeric"
          value={cnpj}
          onChange={(ev) => setCnpj(mascaraCnpj(ev.target.value))}
          icon={<Buildings size={18} />}
          mono
          error={campoErro(fields, 'cgc_cpf')}
          required
        />
        <Campo
          label="Código"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={codigo}
          onChange={(ev) => setCodigo(soDigitos(ev.target.value).slice(0, 6))}
          icon={<LockKey size={18} />}
          mono
          inputClassName="tracking-[0.4em]"
          error={campoErro(fields, 'code')}
          required
        />

        {geral ? (
          <p className="rounded-control bg-danger-soft px-3 py-2 text-[13px] font-medium text-danger">
            {geral}
          </p>
        ) : null}
        {ok ? (
          <p className="text-[13px] font-medium text-success">{ok}</p>
        ) : null}

        <BotaoPrimario disabled={enviando || codigo.length !== 6}>
          {enviando ? 'Verificando…' : 'Confirmar'}
        </BotaoPrimario>
      </form>

      <div className="mt-4 flex items-center justify-between text-[13px]">
        <button
          type="button"
          onClick={() => void reenviar()}
          disabled={reenviando}
          className="font-semibold text-accent hover:text-accent-ink disabled:opacity-60"
        >
          {reenviando ? 'Reenviando…' : 'Reenviar código'}
        </button>
        <Link href="/entrar" className="text-muted hover:text-ink-2">
          Voltar ao login
        </Link>
      </div>
    </div>
  );
}

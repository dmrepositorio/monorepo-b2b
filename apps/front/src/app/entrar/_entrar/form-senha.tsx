'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Buildings, Eye, EyeSlash, LockKey } from '@phosphor-icons/react';
import { apiClient } from '@/lib/api/client';
import { Campo } from './campo';
import { BotaoPrimario } from './botao';
import { campoErro, deApi } from './erros';
import { mascaraCnpj, soDigitos } from './mascaras';

type Passo = 'cnpj' | 'codigo';

export function FormSenha() {
  const [passo, setPasso] = useState<Passo>('cnpj');
  const [cnpj, setCnpj] = useState('');
  const [usuarioId, setUsuarioId] = useState<number | null>(null);
  const [detalhes, setDetalhes] = useState<string | null>(null);
  const [codigo, setCodigo] = useState('');
  const [senha, setSenha] = useState('');
  const [mostrar, setMostrar] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [geral, setGeral] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]> | null>(null);

  async function pedirCodigo(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    setGeral(null);
    setFields(null);
    try {
      const digits = soDigitos(cnpj);
      const r = await apiClient<{ usuario: number; detalhes: string }>(
        `/user/password/redefine/${digits}`,
        { method: 'POST' },
      );
      setUsuarioId(r.usuario);
      setDetalhes(r.detalhes);
      setPasso('codigo');
    } catch (err) {
      const { message, fields: mapa } = deApi(err);
      setFields(mapa);
      setGeral(mapa ? null : message);
    } finally {
      setEnviando(false);
    }
  }

  async function trocarSenha(e: FormEvent) {
    e.preventDefault();
    if (usuarioId == null) return;
    setEnviando(true);
    setGeral(null);
    setFields(null);
    try {
      await apiClient(`/user/password/change/${usuarioId}`, {
        method: 'PUT',
        body: { code: codigo, password: senha },
      });
      setOk('Senha redefinida. Entre com a nova senha.');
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
      <h1 className="text-[22px] font-extrabold">Redefinir senha</h1>
      <p className="mt-1 mb-6 text-[13.5px] text-muted">
        {passo === 'cnpj'
          ? 'Informe o CNPJ da empresa. Enviamos um código para o e-mail cadastrado.'
          : detalhes ?? 'Digite o código recebido e a nova senha.'}
      </p>

      {ok ? (
        <div className="flex flex-col gap-4">
          <p className="rounded-control bg-accent-soft px-3 py-2 text-[13px] font-medium text-accent-ink">
            {ok}
          </p>
          <Link
            href="/entrar"
            className="flex h-control-lg items-center justify-center rounded-control-lg bg-accent text-[14px] font-extrabold text-white shadow-accent"
          >
            Ir para o login
          </Link>
        </div>
      ) : passo === 'cnpj' ? (
        <form onSubmit={pedirCodigo} className="flex flex-col gap-4">
          <Campo
            label="CNPJ"
            name="cgc_cpf"
            inputMode="numeric"
            value={cnpj}
            onChange={(ev) => setCnpj(mascaraCnpj(ev.target.value))}
            icon={<Buildings size={18} />}
            mono
            error={campoErro(fields, 'cgc_cpf', 'id')}
            required
          />
          {geral ? (
            <p className="rounded-control bg-danger-soft px-3 py-2 text-[13px] font-medium text-danger">
              {geral}
            </p>
          ) : null}
          <BotaoPrimario disabled={enviando || soDigitos(cnpj).length !== 14}>
            {enviando ? 'Enviando…' : 'Enviar código'}
          </BotaoPrimario>
        </form>
      ) : (
        <form onSubmit={trocarSenha} className="flex flex-col gap-4">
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
          <Campo
            label="Nova senha"
            name="password"
            type={mostrar ? 'text' : 'password'}
            autoComplete="new-password"
            minLength={8}
            value={senha}
            onChange={(ev) => setSenha(ev.target.value)}
            icon={<LockKey size={18} />}
            error={campoErro(fields, 'password')}
            required
            right={
              <button
                type="button"
                onClick={() => setMostrar((v) => !v)}
                aria-label={mostrar ? 'Ocultar senha' : 'Mostrar senha'}
                className="flex size-9 items-center justify-center text-muted-2 hover:text-ink-2"
              >
                {mostrar ? <EyeSlash size={18} /> : <Eye size={18} />}
              </button>
            }
          />
          {geral ? (
            <p className="rounded-control bg-danger-soft px-3 py-2 text-[13px] font-medium text-danger">
              {geral}
            </p>
          ) : null}
          <BotaoPrimario disabled={enviando || codigo.length !== 6 || senha.length < 8}>
            {enviando ? 'Salvando…' : 'Redefinir senha'}
          </BotaoPrimario>
          <button
            type="button"
            onClick={() => {
              setPasso('cnpj');
              setCodigo('');
              setSenha('');
            }}
            className="text-[13px] font-semibold text-muted hover:text-ink-2"
          >
            Usar outro CNPJ
          </button>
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

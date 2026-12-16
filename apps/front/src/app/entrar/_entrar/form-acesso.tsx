'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Eye, EyeSlash, LockKey } from '@phosphor-icons/react';
import { apiClient } from '@/lib/api/client';
import { Campo } from './campo';
import { BotaoPrimario } from './botao';
import { campoErro, deApi } from './erros';

type Link = { nome: string; email: string; finalidade: 'convite' | 'senha' };

/**
 * Página do link do e-mail: o vendedor cria a primeira senha (convite) ou
 * uma nova (redefinição). O link vale uma vez só.
 */
export function FormAcesso({ token }: { token: string }) {
  const [link, setLink] = useState<Link | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [senha, setSenha] = useState('');
  const [confirma, setConfirma] = useState('');
  const [mostrar, setMostrar] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [geral, setGeral] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]> | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setGeral('Link incompleto. Abra o link do e-mail de novo.');
      setCarregando(false);
      return;
    }
    apiClient<Link>(`/gateway/acesso/${encodeURIComponent(token)}`)
      .then(setLink)
      .catch((err) => setGeral(deApi(err).message || 'Link inválido ou vencido.'))
      .finally(() => setCarregando(false));
  }, [token]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setGeral(null);
    setFields(null);
    if (senha !== confirma) {
      setGeral('A confirmação não confere com a senha.');
      return;
    }
    setEnviando(true);
    try {
      const r = await apiClient<{ email: string }>(
        `/gateway/acesso/${encodeURIComponent(token)}`,
        { method: 'POST', body: { senha } },
      );
      setOk(`Senha salva. Entre no app ou na loja com ${r.email} e a senha nova.`);
    } catch (err) {
      const { message, fields: mapa } = deApi(err);
      setFields(mapa);
      setGeral(mapa ? null : message || 'Não foi possível salvar a senha.');
    } finally {
      setEnviando(false);
    }
  }

  const convite = link?.finalidade !== 'senha';

  return (
    <div className="rounded-card-lg bg-card p-6 text-ink shadow-float loja:p-8">
      <h1 className="text-[22px] font-extrabold">{convite ? 'Criar senha' : 'Nova senha'}</h1>
      <p className="mt-1 mb-6 text-[13.5px] text-muted">
        {link
          ? `${link.nome}, o seu login é ${link.email}.`
          : carregando
            ? 'Conferindo o link…'
            : 'Não foi possível abrir este link.'}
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
      ) : link ? (
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <Campo
            label="Senha"
            name="senha"
            type={mostrar ? 'text' : 'password'}
            autoComplete="new-password"
            minLength={8}
            maxLength={72}
            value={senha}
            onChange={(ev) => setSenha(ev.target.value)}
            icon={<LockKey size={18} />}
            error={campoErro(fields, 'senha')}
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
          <Campo
            label="Confirmar senha"
            name="confirma"
            type={mostrar ? 'text' : 'password'}
            autoComplete="new-password"
            minLength={8}
            maxLength={72}
            value={confirma}
            onChange={(ev) => setConfirma(ev.target.value)}
            icon={<LockKey size={18} />}
            required
          />
          <p className="text-[12.5px] text-muted">Mínimo de 8 caracteres.</p>
          {geral ? (
            <p className="rounded-control bg-danger-soft px-3 py-2 text-[13px] font-medium text-danger">
              {geral}
            </p>
          ) : null}
          <BotaoPrimario disabled={enviando || senha.length < 8 || !confirma}>
            {enviando ? 'Salvando…' : 'Salvar senha'}
          </BotaoPrimario>
        </form>
      ) : geral ? (
        <div className="flex flex-col gap-4">
          <p className="rounded-control bg-danger-soft px-3 py-2 text-[13px] font-medium text-danger">
            {geral}
          </p>
          <p className="text-[13px] text-muted">
            Convite vencido: peça um novo ao administrador. Esqueceu a senha?{' '}
            <Link href="/entrar/senha-vendedor" className="font-semibold text-accent">
              Pedir outro link
            </Link>
            .
          </p>
        </div>
      ) : null}

      <p className="mt-4 text-right text-[13px]">
        <Link href="/entrar" className="text-muted hover:text-ink-2">
          Voltar ao login
        </Link>
      </p>
    </div>
  );
}

'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Buildings,
  EnvelopeSimple,
  Eye,
  EyeSlash,
  LockKey,
} from '@phosphor-icons/react';
import { login } from '@/features/auth/actions';
import { apiClient } from '@/lib/api/client';
import type { LoginResult } from '@/lib/api/types';
import { Checkbox } from '@/components/ui/Checkbox';
import { useMarca } from '@/features/marca/marca-provider';
import { Campo } from './campo';
import { BotaoPrimario } from './botao';
import { campoErro, deApi } from './erros';
import { mascaraCnpj, soDigitos } from './mascaras';
import { useBuscaStore } from '@/features/busca/busca.store';

export function FormEntrar() {
  const router = useRouter();
  const params = useSearchParams();
  const { recursos } = useMarca();
  const temCliente = recursos.acesso_cliente !== false;
  const temVendedor = recursos.acesso_vendedor !== false;
  const [vendedor, setVendedor] = useState(!temCliente);
  const [identidade, setIdentidade] = useState('');
  const [senha, setSenha] = useState('');
  const [mostrar, setMostrar] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [geral, setGeral] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]> | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    setGeral(null);
    setFields(null);

    try {
      if (vendedor) {
        // login() da fundação só fala type=b2b. Vendedor entra com o e-mail
        // da conta do B2B; o proxy do Next ainda grava o cookie e tira o JWT.
        const r = await apiClient<LoginResult>('/gateway/login?type=seller', {
          method: 'POST',
          body: { username: identidade.trim(), password: senha },
        });
        if (!r.autorizado) {
          setGeral(r.motivo);
          return;
        }
      } else {
        const r = await login(soDigitos(identidade) || identidade.trim(), senha);
        if (!r.autorizado) {
          setGeral(r.motivo);
          return;
        }
      }
      // Vendedor vai para o painel dele, como no app. Só um `next` que não
      // seja a home (ex.: link de pedido) tem precedência.
      const next = params.get('next');
      const nextValido = next?.startsWith('/') && !next.startsWith('//') ? next : null;
      if (vendedor) {
        // Navegação completa: o login do vendedor passa pelo proxy (não por
        // server action), e o router do client manteria o layout deslogado.
        window.location.assign(nextValido && nextValido !== '/' ? nextValido : '/vendedor');
        return;
      }
      router.refresh();
      // Volta para onde a pessoa estava quando pedimos o login. Só caminho
      // interno: `next` vem da URL, e aceitar destino absoluto abriria
      // redirecionamento para fora do site.
      const pendente = useBuscaStore.getState().href();
      const destino = nextValido ?? (pendente !== '/busca' ? pendente : '/');
      router.push(destino);
    } catch (err) {
      const { message, fields: mapa, status } = deApi(err);
      setFields(mapa);
      // Credencial errada volta 400 (não 401). 412 pinta o campo.
      setGeral(mapa ? null : status === 400 ? message || 'CNPJ ou senha inválidos' : message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <Campo
        label={vendedor ? 'E-mail' : 'CNPJ'}
        name={vendedor ? 'username' : 'cgc_cpf'}
        autoComplete={vendedor ? 'email' : 'username'}
        inputMode={vendedor ? 'email' : 'numeric'}
        value={identidade}
        onChange={(ev) =>
          setIdentidade(vendedor ? ev.target.value : mascaraCnpj(ev.target.value))
        }
        icon={vendedor ? <EnvelopeSimple size={18} /> : <Buildings size={18} />}
        mono={!vendedor}
        error={campoErro(fields, 'cgc_cpf', 'username')}
        required
      />

      <Campo
        label="Senha"
        name="password"
        type={mostrar ? 'text' : 'password'}
        autoComplete="current-password"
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

      <div className="flex items-center justify-between gap-3">
        {temCliente && temVendedor ? (
          <Checkbox
            checked={vendedor}
            onChange={(v) => {
              setVendedor(v);
              setIdentidade('');
            }}
            label="Sou vendedor(a)"
          />
        ) : null}
        <Link
          href={vendedor ? '/entrar/senha-vendedor' : '/entrar/senha'}
          className="text-[13px] font-semibold text-accent hover:text-accent-ink"
        >
          Esqueci a senha
        </Link>
      </div>

      {geral ? (
        <p className="rounded-control bg-danger-soft px-3 py-2 text-[13px] font-medium text-danger">
          {geral}
          {geral.toLowerCase().includes('verific') ? (
            <>
              {' '}
              <Link
                href={`/entrar/verificar?cnpj=${soDigitos(identidade)}`}
                className="underline"
              >
                Verificar agora
              </Link>
            </>
          ) : null}
        </p>
      ) : null}

      <BotaoPrimario disabled={enviando}>
        {enviando ? 'Entrando…' : 'Entrar'}
      </BotaoPrimario>
    </form>
  );
}

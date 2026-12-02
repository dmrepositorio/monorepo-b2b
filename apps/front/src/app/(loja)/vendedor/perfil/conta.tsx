'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { apiClient } from '@/lib/api/client';
import { deApi } from '@/app/entrar/_entrar/erros';
import { useSession, useSessionDetalhe } from '@/features/auth/session-provider';
import {
  Cartao,
  Erro,
  Linha,
  Rotulo,
  botaoPrimario,
  botaoSecundario,
  campo,
} from '../_vendedor/ui';

function Ok({ children }: { children: string }) {
  return (
    <p className="rounded-control bg-success/10 px-4 py-3 text-[13.5px] font-semibold text-success">
      {children}
    </p>
  );
}

/**
 * Cartão de dados + formulário de e-mail do vendedor.
 * O e-mail sai do HTML inicial e é buscado sob demanda via `/api/gateway/sessao`.
 */
export function DadosPerfilVendedor({
  nomeusu,
  nomeusucplt,
  codvend,
  empresa,
}: {
  nomeusu: string | null;
  nomeusucplt: string | null;
  codvend: number;
  empresa: string | null;
}) {
  const { detalhe, carregando, erro, recarregar } = useSessionDetalhe(true);
  const [emailAtual, setEmailAtual] = useState<string | null>(null);

  useEffect(() => {
    if (detalhe) {
      setEmailAtual(detalhe.email ?? null);
    }
  }, [detalhe]);

  const valorEmail = erro
    ? 'Erro ao carregar'
    : carregando && !detalhe
      ? 'Carregando…'
      : emailAtual;

  return (
    <>
      <Cartao titulo="Dados do perfil">
        <Linha rotulo="Usuário" valor={nomeusu} />
        <Linha rotulo="Nome completo" valor={nomeusucplt} />
        <Linha rotulo="Código do vendedor" valor={String(codvend)} />
        <Linha rotulo="E-mail" valor={valorEmail} />
        <Linha rotulo="Empresa" valor={empresa} />
        {erro ? (
          <div className="mt-3 grid gap-2">
            <Erro>{erro}</Erro>
            <div>
              <button type="button" onClick={recarregar} className={botaoSecundario}>
                Tentar novamente
              </button>
            </div>
          </div>
        ) : null}
      </Cartao>
      <AlterarEmail
        atual={emailAtual}
        carregando={carregando && !detalhe}
        erroCarga={erro}
        onTentarNovamente={recarregar}
        onSalvo={setEmailAtual}
      />
    </>
  );
}

/** E-mail do vendedor: grava no ERP (TSIUSU) e no B2B. */
export function AlterarEmail({
  atual,
  carregando = false,
  erroCarga = null,
  onTentarNovamente,
  onSalvo,
}: {
  atual: string | null;
  carregando?: boolean;
  erroCarga?: string | null;
  onTentarNovamente?: () => void;
  onSalvo?: (novoEmail: string) => void;
}) {
  const router = useRouter();
  const { invalidarSessaoDetalhe } = useSession();
  const [email, setEmail] = useState(atual ?? '');
  const [editado, setEditado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  useEffect(() => {
    if (!editado && atual != null) {
      setEmail(atual);
    }
  }, [atual, editado]);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    setErro(null);
    setOk(null);
    try {
      const r = await apiClient<{ email: string }>('/gateway/perfil/email', {
        method: 'PATCH',
        body: { email: email.trim() },
      });
      setEmail(r.email);
      setEditado(false);
      onSalvo?.(r.email);
      invalidarSessaoDetalhe();
      setOk('E-mail alterado no ERP e no B2B.');
      router.refresh();
    } catch (err) {
      setErro(deApi(err).message || 'Não foi possível alterar o e-mail');
    } finally {
      setEnviando(false);
    }
  }

  const igual = email.trim().toLowerCase() === (atual ?? '').trim().toLowerCase();

  return (
    <Cartao titulo="E-mail">
      <form onSubmit={salvar} className="grid gap-3">
        <div>
          <Rotulo htmlFor="perfil-email">E-mail</Rotulo>
          <input
            id="perfil-email"
            className={campo}
            type="email"
            autoComplete="email"
            maxLength={120}
            required
            disabled={carregando || Boolean(erroCarga)}
            placeholder={carregando ? 'Carregando…' : undefined}
            value={email}
            onChange={(e) => {
              setEditado(true);
              setEmail(e.target.value);
              setOk(null);
            }}
          />
        </div>
        {erroCarga ? (
          <div className="grid gap-2">
            <Erro>{erroCarga}</Erro>
            {onTentarNovamente ? (
              <div>
                <button type="button" onClick={onTentarNovamente} className={botaoSecundario}>
                  Tentar novamente
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
        {erro ? <Erro>{erro}</Erro> : null}
        {ok ? <Ok>{ok}</Ok> : null}
        <div>
          <button
            type="submit"
            className={botaoPrimario}
            disabled={carregando || Boolean(erroCarga) || enviando || igual || !email.trim()}
          >
            {enviando ? 'Salvando…' : 'Salvar e-mail'}
          </button>
        </div>
      </form>
    </Cartao>
  );
}

/**
 * Senha do vendedor = senha do ERP. Troca lá; a política (números, sequência,
 * repetição) é do Sankhya, e a recusa aparece com o texto dele.
 */
export function AlterarSenha() {
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const [confirma, setConfirma] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setOk(null);

    if (nova !== confirma) {
      setErro('A confirmação não confere com a nova senha.');
      return;
    }

    setEnviando(true);
    try {
      await apiClient('/gateway/perfil/senha', {
        method: 'PATCH',
        body: { senha_atual: atual, nova_senha: nova },
      });
      setAtual('');
      setNova('');
      setConfirma('');
      setOk('Senha alterada. Use a nova senha no próximo login, aqui, no app e no ERP.');
    } catch (err) {
      setErro(deApi(err).message || 'Não foi possível alterar a senha');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Cartao titulo="Alterar senha">
      <form onSubmit={salvar} className="grid gap-3">
        <p className="text-[13px] text-muted">
          É a mesma senha do ERP: muda aqui, no app e no Sankhya. Mínimo de 6 caracteres, com pelo
          menos 2 números e sem sequências como 1234.
        </p>
        <div>
          <Rotulo htmlFor="perfil-senha-atual">Senha atual</Rotulo>
          <input
            id="perfil-senha-atual"
            className={campo}
            type="password"
            autoComplete="current-password"
            required
            value={atual}
            onChange={(e) => setAtual(e.target.value)}
          />
        </div>
        <div>
          <Rotulo htmlFor="perfil-senha-nova">Nova senha</Rotulo>
          <input
            id="perfil-senha-nova"
            className={campo}
            type="password"
            autoComplete="new-password"
            minLength={6}
            maxLength={100}
            required
            value={nova}
            onChange={(e) => setNova(e.target.value)}
          />
        </div>
        <div>
          <Rotulo htmlFor="perfil-senha-confirma">Confirmar nova senha</Rotulo>
          <input
            id="perfil-senha-confirma"
            className={campo}
            type="password"
            autoComplete="new-password"
            required
            value={confirma}
            onChange={(e) => setConfirma(e.target.value)}
          />
        </div>
        {erro ? <Erro>{erro}</Erro> : null}
        {ok ? <Ok>{ok}</Ok> : null}
        <div>
          <button
            type="submit"
            className={botaoPrimario}
            disabled={enviando || !atual || !nova || !confirma}
          >
            {enviando ? 'Alterando…' : 'Alterar senha'}
          </button>
        </div>
      </form>
    </Cartao>
  );
}

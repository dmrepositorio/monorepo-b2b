'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { apiClient } from '@/lib/api/client';
import type { ClienteDetalhe, EnderecoCep, FieldErrors } from '@/lib/api/types';
import { campoErro, deApi } from '@/app/entrar/_entrar/erros';
import {
  mascaraCep,
  mascaraCnpj,
  mascaraTel,
  soDigitos,
} from '@/app/entrar/_entrar/mascaras';
import { Cartao, Erro, Rotulo, botaoPrimario, botaoSecundario, campo } from '../../_vendedor/ui';

function mascaraCpf(valor: string): string {
  const d = soDigitos(valor).slice(0, 11);
  return d
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2');
}

/**
 * Cadastro e edição do cliente, com as mesmas regras do app:
 * documento, tipo e IE só no cadastro (na edição a API recusa com 412);
 * o endereço tem de resolver pelo CEP antes de salvar.
 */
export function FormCliente({
  codvend,
  cliente,
  inicial,
  visitaId,
}: {
  codvend: number;
  cliente?: ClienteDetalhe;
  inicial?: { nome?: string; telefone?: string };
  visitaId?: number;
}) {
  const router = useRouter();
  const editando = !!cliente;
  const [tipo, setTipo] = useState<'J' | 'F'>(cliente?.tippessoa === 'F' ? 'F' : 'J');
  const [documento, setDocumento] = useState(cliente?.cgc_cpf ?? '');
  const [isento, setIsento] = useState(false);
  const [ie, setIe] = useState('');
  const [nome, setNome] = useState(cliente?.nomeparc ?? inicial?.nome ?? '');
  const [razao, setRazao] = useState(cliente?.razaosocial ?? '');
  const [email, setEmail] = useState(cliente?.email ?? '');
  const [telefone, setTelefone] = useState(
    mascaraTel(cliente?.telefone ?? inicial?.telefone ?? ''),
  );
  const cepOriginal = soDigitos(cliente?.endereco?.cep ?? '');
  const [cep, setCep] = useState(mascaraCep(cepOriginal));
  const [endereco, setEndereco] = useState<EnderecoCep | null>(
    cliente?.endereco?.cep
      ? {
          cep: cepOriginal,
          logradouro: cliente.endereco.logradouro ?? null,
          bairro: cliente.endereco.bairro ?? null,
          cidade: cliente.endereco.cidade ?? null,
          uf: cliente.endereco.uf ?? null,
        }
      : null,
  );
  const [buscandoCep, setBuscandoCep] = useState(false);
  const [erroCep, setErroCep] = useState<string | null>(null);
  const [numero, setNumero] = useState(cliente?.endereco?.numend ?? '');
  const [complemento, setComplemento] = useState(cliente?.endereco?.complemento ?? '');
  const [enviando, setEnviando] = useState(false);
  const [geral, setGeral] = useState<string | null>(null);
  const [fields, setFields] = useState<FieldErrors | null>(null);

  async function buscarCep(valor: string) {
    const d = soDigitos(valor);
    setEndereco(null);
    setErroCep(null);
    if (d.length !== 8) return;
    setBuscandoCep(true);
    try {
      setEndereco(await apiClient<EnderecoCep>(`/customers/cep/${d}`));
    } catch (err) {
      setErroCep(deApi(err).message || 'CEP não encontrado');
    } finally {
      setBuscandoCep(false);
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setGeral(null);
    setFields(null);

    const doc = soDigitos(documento);
    const cepDig = soDigitos(cep);
    const mudouCep = !editando || cepDig !== cepOriginal;

    if (!editando && doc.length !== (tipo === 'J' ? 14 : 11)) {
      setFields({ document: [tipo === 'J' ? 'CNPJ deve ter 14 dígitos' : 'CPF deve ter 11 dígitos'] });
      return;
    }
    if (!editando && !isento && !ie.trim()) {
      setFields({ state_registration: ['Informe a inscrição estadual ou marque isento'] });
      return;
    }
    if (mudouCep && !endereco) {
      setFields({ postal_code: ['Busque um CEP válido antes de salvar'] });
      return;
    }

    setEnviando(true);
    try {
      const comum = {
        name: nome.trim(),
        corporate_name: razao.trim() || undefined,
        email: email.trim() || undefined,
        phone: soDigitos(telefone) || undefined,
        address_number: numero.trim() || undefined,
        complement: complemento.trim() || undefined,
      };

      const salvo = editando
        ? await apiClient<ClienteDetalhe>(`/customers/${cliente.codparc}`, {
            method: 'PUT',
            body: { ...comum, ...(mudouCep ? { postal_code: cepDig } : {}) },
          })
        : await apiClient<ClienteDetalhe>('/customers', {
            method: 'POST',
            body: {
              ...comum,
              document: doc,
              person_type: tipo,
              postal_code: cepDig,
              state_registration: isento ? 'ISENTO' : ie.trim(),
              seller_id: codvend,
            },
          });

      // Prospect da agenda virou cliente: a visita passa a apontar para ele.
      if (visitaId && !editando) {
        await apiClient(`/visits/${visitaId}`, {
          method: 'PUT',
          body: { codparc: salvo.codparc },
        }).catch(() => undefined);
      }

      router.push(`/vendedor/clientes/${salvo.codparc}`);
      router.refresh();
    } catch (err) {
      const { message, fields: mapa } = deApi(err);
      setFields(mapa);
      setGeral(mapa ? null : message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4 loja:grid-cols-2">
      <Cartao titulo="Dados">
        <div className="grid gap-3.5">
          {!editando ? (
            <div className="flex gap-2">
              {(['J', 'F'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setTipo(t);
                    setDocumento('');
                  }}
                  className={`flex-1 rounded-control py-2.5 text-[13px] font-extrabold transition-colors ${
                    tipo === t ? 'bg-accent text-white' : 'border border-line-strong bg-card text-ink-2'
                  }`}
                >
                  {t === 'J' ? 'Pessoa jurídica' : 'Pessoa física'}
                </button>
              ))}
            </div>
          ) : null}

          <Campo rotulo={tipo === 'J' ? 'CNPJ *' : 'CPF *'} erro={campoErro(fields, 'document')}>
            <input
              className={campo}
              value={tipo === 'J' ? mascaraCnpj(documento) : mascaraCpf(documento)}
              onChange={(e) => setDocumento(soDigitos(e.target.value))}
              disabled={editando}
              inputMode="numeric"
            />
          </Campo>

          {!editando ? (
            <Campo rotulo="Inscrição estadual" erro={campoErro(fields, 'state_registration')}>
              <input
                className={campo}
                value={isento ? 'ISENTO' : ie}
                onChange={(e) => setIe(e.target.value)}
                disabled={isento}
                maxLength={16}
              />
              <label className="mt-2 flex items-center gap-2 text-[13px] text-ink-2">
                <input
                  type="checkbox"
                  checked={isento}
                  onChange={(e) => setIsento(e.target.checked)}
                  className="h-4 w-4 accent-[#EB5A0E]"
                />
                Isento de inscrição estadual
              </label>
            </Campo>
          ) : null}

          <Campo rotulo="Nome fantasia *" erro={campoErro(fields, 'name')}>
            <input className={campo} value={nome} onChange={(e) => setNome(e.target.value)} maxLength={100} required />
          </Campo>
          <Campo rotulo="Razão social" erro={campoErro(fields, 'corporate_name')}>
            <input className={campo} value={razao} onChange={(e) => setRazao(e.target.value)} maxLength={100} />
          </Campo>
          <Campo rotulo="E-mail" erro={campoErro(fields, 'email')}>
            <input className={campo} type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={80} />
          </Campo>
          <Campo rotulo="Telefone" erro={campoErro(fields, 'phone')}>
            <input
              className={campo}
              value={telefone}
              onChange={(e) => setTelefone(mascaraTel(e.target.value))}
              inputMode="tel"
              placeholder="DDD + número"
            />
          </Campo>
        </div>
      </Cartao>

      <Cartao titulo="Endereço">
        <div className="grid gap-3.5">
          <Campo rotulo="CEP *" erro={campoErro(fields, 'postal_code') ?? erroCep ?? undefined}>
            <input
              className={campo}
              value={cep}
              inputMode="numeric"
              onChange={(e) => {
                const v = mascaraCep(e.target.value);
                setCep(v);
                void buscarCep(v);
              }}
            />
          </Campo>
          {buscandoCep ? (
            <p className="text-[13px] text-muted">Buscando endereço…</p>
          ) : endereco ? (
            <p className="rounded-control bg-warm-1 px-3.5 py-2.5 text-[13.5px] text-ink-2">
              {endereco.logradouro}
              {endereco.bairro ? ` · ${endereco.bairro}` : ''}
              <br />
              {endereco.cidade}
              {endereco.uf ? `/${endereco.uf}` : ''}
            </p>
          ) : null}
          <div className="grid grid-cols-[120px_1fr] gap-3">
            <Campo rotulo="Número" erro={campoErro(fields, 'address_number')}>
              <input className={campo} value={numero} onChange={(e) => setNumero(e.target.value)} maxLength={6} />
            </Campo>
            <Campo rotulo="Complemento" erro={campoErro(fields, 'complement')}>
              <input className={campo} value={complemento} onChange={(e) => setComplemento(e.target.value)} maxLength={70} />
            </Campo>
          </div>
        </div>
      </Cartao>

      <div className="flex flex-wrap items-center justify-end gap-3 loja:col-span-2">
        {geral ? <div className="mr-auto"><Erro>{geral}</Erro></div> : null}
        <button type="button" className={botaoSecundario} onClick={() => router.back()}>
          Cancelar
        </button>
        <button type="submit" className={botaoPrimario} disabled={enviando}>
          {enviando ? 'Salvando…' : editando ? 'Salvar alterações' : 'Cadastrar cliente'}
        </button>
      </div>
    </form>
  );
}

function Campo({ rotulo, erro, children }: { rotulo: string; erro?: string; children: ReactNode }) {
  return (
    <div>
      <Rotulo>{rotulo}</Rotulo>
      {children}
      {erro ? <p className="mt-1 text-[12px] font-semibold text-danger">{erro}</p> : null}
    </div>
  );
}

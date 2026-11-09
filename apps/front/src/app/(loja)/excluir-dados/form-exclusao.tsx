'use client';

import { useState, type FormEvent } from 'react';
import { Buildings, EnvelopeSimple, User } from '@phosphor-icons/react';
import { apiClient } from '@/lib/api/client';
import { Campo } from '@/app/entrar/_entrar/campo';
import { BotaoPrimario } from '@/app/entrar/_entrar/botao';
import { campoErro, deApi } from '@/app/entrar/_entrar/erros';
import { mascaraCnpj, soDigitos } from '@/app/entrar/_entrar/mascaras';

export function FormExclusao() {
  const [cnpj, setCnpj] = useState('');
  const [email, setEmail] = useState('');
  const [responsavel, setResponsavel] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const [geral, setGeral] = useState<string | null>(null);
  const [fields, setFields] = useState<ReturnType<typeof deApi>['fields']>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    setGeral(null);
    setFields(null);
    try {
      await apiClient('/exclusao-dados', {
        method: 'POST',
        body: { cnpj: soDigitos(cnpj), email: email.trim(), responsavel: responsavel.trim() },
      });
      setEnviado(true);
    } catch (err) {
      const { message, fields: mapa } = deApi(err);
      setFields(mapa);
      setGeral(mapa ? null : message);
    } finally {
      setEnviando(false);
    }
  }

  if (enviado) {
    return (
      <div className="rounded-card border border-line bg-card p-5" role="status">
        <p className="text-[16px] font-extrabold text-ink">Pedido recebido</p>
        <p className="mt-2 text-[14px] text-ink-2">
          Vamos conferir os dados e responder em {email.trim()} em até 30 dias.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3.5 rounded-card border border-line bg-card p-5">
      <Campo
        label="CNPJ"
        name="cnpj"
        icon={<Buildings size={18} />}
        inputMode="numeric"
        required
        mono
        value={cnpj}
        onChange={(e) => setCnpj(mascaraCnpj(e.target.value))}
        placeholder="00.000.000/0000-00"
        error={campoErro(fields, 'cnpj')}
      />
      <Campo
        label="E-mail"
        name="email"
        type="email"
        icon={<EnvelopeSimple size={18} />}
        required
        maxLength={180}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="email@empresa.com.br"
        error={campoErro(fields, 'email')}
      />
      <Campo
        label="Responsável"
        name="responsavel"
        icon={<User size={18} />}
        required
        maxLength={120}
        value={responsavel}
        onChange={(e) => setResponsavel(e.target.value)}
        placeholder="Nome de quem pede a exclusão"
        error={campoErro(fields, 'responsavel')}
      />
      {geral ? (
        <p className="rounded-control bg-danger-soft px-3 py-2 text-[12.5px] font-semibold text-danger">{geral}</p>
      ) : null}
      <BotaoPrimario disabled={enviando}>{enviando ? 'Enviando…' : 'Pedir exclusão dos dados'}</BotaoPrimario>
    </form>
  );
}

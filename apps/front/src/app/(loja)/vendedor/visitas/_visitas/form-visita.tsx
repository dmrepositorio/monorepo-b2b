'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { apiClient } from '@/lib/api/client';
import type { FieldErrors, Visita } from '@/lib/api/types';
import { campoErro, deApi } from '@/app/entrar/_entrar/erros';
import { mascaraTel, soDigitos } from '@/app/entrar/_entrar/mascaras';
import { SeletorCliente } from '../../_vendedor/seletor-cliente';
import { Cartao, Erro, Rotulo, botaoPrimario, botaoSecundario, campo } from '../../_vendedor/ui';

type ClienteEscolhido = { codparc: number; nome: string } | null;

const TZ = 'America/Sao_Paulo';

function partes(iso?: string) {
  if (!iso) return { data: new Date().toLocaleDateString('sv-SE', { timeZone: TZ }), hora: '09:00' };
  const d = new Date(iso);
  return {
    data: d.toLocaleDateString('sv-SE', { timeZone: TZ }),
    hora: d.toLocaleTimeString('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }),
  };
}

/** Agendar ou editar visita: cliente da base ou prospect digitado. */
export function FormVisita({
  codvend,
  visita,
  clienteInicial,
}: {
  codvend: number;
  visita?: Visita;
  clienteInicial?: ClienteEscolhido;
}) {
  const router = useRouter();
  const inicio = partes(visita?.scheduled_at);
  const [cliente, setCliente] = useState<ClienteEscolhido>(
    visita?.codparc ? { codparc: visita.codparc, nome: visita.customer_name } : clienteInicial ?? null,
  );
  const [prospect, setProspect] = useState(!!visita && !visita.codparc);
  const [nome, setNome] = useState(visita && !visita.codparc ? visita.customer_name : '');
  const [telefone, setTelefone] = useState(mascaraTel(visita?.phone ?? ''));
  const [data, setData] = useState(inicio.data);
  const [hora, setHora] = useState(inicio.hora);
  const [notas, setNotas] = useState(visita?.notes ?? '');
  const [enviando, setEnviando] = useState(false);
  const [geral, setGeral] = useState<string | null>(null);
  const [fields, setFields] = useState<FieldErrors | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setGeral(null);
    setFields(null);

    const nomeCliente = prospect ? nome.trim() : cliente?.nome;
    if (!nomeCliente) {
      setGeral(prospect ? 'Digite o nome do prospect.' : 'Escolha um cliente.');
      return;
    }

    // A data/hora digitada é de Brasília; a API guarda em UTC.
    const scheduled_at = new Date(`${data}T${hora}:00-03:00`).toISOString();
    const body = {
      codparc: prospect ? null : cliente?.codparc,
      customer_name: nomeCliente,
      phone: soDigitos(telefone) || undefined,
      scheduled_at,
      notes: notas.trim() || undefined,
    };

    setEnviando(true);
    try {
      if (visita) {
        await apiClient(`/visits/${visita.id}`, { method: 'PUT', body });
      } else {
        await apiClient('/visits', {
          method: 'POST',
          body: { ...body, seller_id: codvend, codparc: body.codparc ?? undefined },
        });
      }
      router.push('/vendedor/visitas');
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
    <form onSubmit={onSubmit} className="max-w-[720px]">
      <Cartao>
        <div className="grid gap-4">
          <div>
            <Rotulo>Cliente</Rotulo>
            {prospect ? (
              <input
                className={campo}
                placeholder="Nome do prospect"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
              />
            ) : cliente ? (
              <div className="flex items-center justify-between gap-3 rounded-control border border-line-strong bg-warm-1 px-3.5 py-2.5">
                <span className="truncate text-[14px] font-bold text-ink">
                  {cliente.nome} <span className="font-mono text-[12px] text-muted">#{cliente.codparc}</span>
                </span>
                <button type="button" className="text-[13px] font-bold text-accent" onClick={() => setCliente(null)}>
                  Trocar
                </button>
              </div>
            ) : (
              <SeletorCliente
                codvend={codvend}
                onEscolher={(c) => {
                  setCliente({ codparc: c.codparc, nome: c.nomeparc ?? c.razaosocial ?? `#${c.codparc}` });
                  if (!telefone && c.telefone) setTelefone(mascaraTel(c.telefone));
                }}
              />
            )}
            <label className="mt-2 flex items-center gap-2 text-[13px] text-ink-2">
              <input
                type="checkbox"
                checked={prospect}
                onChange={(e) => setProspect(e.target.checked)}
                className="h-4 w-4 accent-[#EB5A0E]"
              />
              Prospect sem cadastro — digitar nome
            </label>
            {campoErro(fields, 'customer_name', 'codparc') ? (
              <p className="mt-1 text-[12px] font-semibold text-danger">
                {campoErro(fields, 'customer_name', 'codparc')}
              </p>
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Rotulo>Data</Rotulo>
              <input type="date" className={campo} value={data} onChange={(e) => setData(e.target.value)} required />
            </div>
            <div>
              <Rotulo>Hora</Rotulo>
              <input type="time" className={campo} value={hora} onChange={(e) => setHora(e.target.value)} required />
            </div>
          </div>
          {campoErro(fields, 'scheduled_at') ? (
            <p className="-mt-2 text-[12px] font-semibold text-danger">{campoErro(fields, 'scheduled_at')}</p>
          ) : null}

          <div>
            <Rotulo>Telefone</Rotulo>
            <input
              className={campo}
              placeholder="DDD + número"
              value={telefone}
              inputMode="tel"
              onChange={(e) => setTelefone(mascaraTel(e.target.value))}
            />
          </div>

          <div>
            <Rotulo>Observações</Rotulo>
            <textarea
              className={`${campo} h-auto min-h-[96px] py-2.5`}
              placeholder="Objetivo da visita, produtos a apresentar…"
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
            />
          </div>
        </div>
      </Cartao>

      <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
        {geral ? <div className="mr-auto"><Erro>{geral}</Erro></div> : null}
        <button type="button" className={botaoSecundario} onClick={() => router.back()}>
          Cancelar
        </button>
        <button type="submit" className={botaoPrimario} disabled={enviando}>
          {enviando ? 'Salvando…' : visita ? 'Salvar visita' : 'Agendar visita'}
        </button>
      </div>
    </form>
  );
}

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { listMailing, type Inscrito } from '../../lib/api';

/**
 * Quem se cadastrou na newsletter da vitrine.
 *
 * Só leitura: quem entra é o visitante pelo rodapé da home, e a saída é pedido
 * dela. Descadastro marca a data em vez de apagar a linha — a lei exige poder
 * provar que a pessoa pediu para sair, e apagar destrói essa prova. Por isso a
 * lista mostra também quem saiu, com a etiqueta.
 */
export default function MailingPage() {
  const [busca, setBusca] = useState('');

  const mailing = useQuery({
    queryKey: ['mailing', busca],
    queryFn: () =>
      listMailing({ limit: 500, ...(busca.trim() ? { busca: busca.trim() } : {}) }),
  });

  const inscritos = mailing.data?.inscritos ?? [];

  return (
    <div className="page">
      <header className="page-header row">
        <div>
          <h1>Mailing</h1>
          <p className="muted">Cadastros da newsletter da vitrine</p>
        </div>
        {inscritos.length > 0 ? (
          <button
            type="button"
            className="btn"
            onClick={() => baixarCsv(inscritos)}
          >
            Baixar CSV
          </button>
        ) : null}
      </header>

      <div className="toolbar card">
        <label>
          Buscar
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Nome ou e-mail"
          />
        </label>
        {mailing.data ? (
          <p className="muted" style={{ margin: 0 }}>
            {mailing.data.ativos} ativos de {mailing.data.total} cadastrados
          </p>
        ) : null}
      </div>

      {mailing.isLoading ? <p className="muted">Carregando…</p> : null}

      {mailing.data && inscritos.length === 0 ? (
        <p className="card muted">
          {busca
            ? 'Nenhum cadastro com esse termo.'
            : 'Ninguém se cadastrou ainda. O formulário fica no rodapé da home.'}
        </p>
      ) : null}

      {inscritos.length > 0 ? (
        <div className="table-wrap card">
          <table>
            <thead>
              <tr>
                <th>E-mail</th>
                <th>Nome</th>
                <th>Origem</th>
                <th>Cadastro</th>
                <th>Situação</th>
              </tr>
            </thead>
            <tbody>
              {inscritos.map((i) => (
                <tr key={i.id}>
                  <td>{i.email}</td>
                  <td>{i.nome ?? <span className="muted">—</span>}</td>
                  <td>{i.origem}</td>
                  <td>{dataBr(i.created_at)}</td>
                  <td>
                    <span className={i.ativo ? 'status-ok' : 'status-blocked'}>
                      {i.ativo ? 'Ativo' : 'Descadastrado'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

function dataBr(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('pt-BR');
}

/**
 * Exporta o que está na tela.
 *
 * Gerado no browser a partir da lista já carregada, em vez de uma rota de
 * export na API: é o mesmo dado, e assim o CSV respeita a busca que a pessoa
 * fez. Com ponto e vírgula porque o Excel em pt-BR espera esse separador.
 */
function baixarCsv(inscritos: Inscrito[]) {
  const linhas = [
    ['email', 'nome', 'origem', 'cadastro', 'situacao'],
    ...inscritos.map((i) => [
      i.email,
      i.nome ?? '',
      i.origem,
      dataBr(i.created_at),
      i.ativo ? 'ativo' : 'descadastrado',
    ]),
  ];

  const csv = linhas
    .map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';'))
    .join('\n');

  // BOM para o Excel abrir os acentos certos.
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'mailing.csv';
  a.click();
  URL.revokeObjectURL(url);
}

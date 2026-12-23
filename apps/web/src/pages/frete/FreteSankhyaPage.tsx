import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiErrorMessage, listTabelasFreteErp, type RotaFreteErp, type TabelaFreteErp } from '../../lib/api';

const moeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const num = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 4 });

function destino(r: RotaFreteErp) {
  if (r.codparcdest) return `Parceiro ${r.codparcdest}`;
  if (r.codciddest) return r.cidade_destino ? `${r.cidade_destino} (${r.codciddest})` : `Cidade ${r.codciddest}`;
  if (r.codregdest) return `Região ${r.codregdest}`;
  if (r.ufdest) return `UF ${r.ufdest}`;
  return 'Qualquer destino';
}

function origem(r: RotaFreteErp) {
  if (r.codcidorig) return r.cidade_origem ? `${r.cidade_origem} (${r.codcidorig})` : `Cidade ${r.codcidorig}`;
  if (r.uforig) return `UF ${r.uforig}`;
  return 'Qualquer origem';
}

function calculo(r: RotaFreteErp) {
  if (r.formula) return r.formula;
  const partes = [
    r.valor ? moeda(r.valor) : null,
    r.percentual ? `${num(r.percentual)}% da nota` : null,
  ].filter(Boolean);
  return partes.length ? partes.join(' + ') : '—';
}

const casa = (t: TabelaFreteErp, termo: string) => {
  if (!termo) return true;
  const alvo = [
    String(t.nucfr),
    t.descricao,
    ...t.transportadoras.map((x) => `${x.codparc} ${x.nome ?? ''}`),
    ...t.rotas.map((r) => r.cidade_destino ?? ''),
  ]
    .join(' ')
    .toUpperCase();
  return termo
    .toUpperCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((p) => alvo.includes(p));
};

/**
 * Frete (Sankhya): as "Tabelas para cálculo de frete" do ERP, com as
 * transportadoras e as rotas que o B2B usa para calcular o frete. Só leitura:
 * o cadastro é feito no Sankhya.
 */
export default function FreteSankhyaPage({ embutida = false }: { embutida?: boolean } = {}) {
  const dados = useQuery({ queryKey: ['frete-sankhya'], queryFn: listTabelasFreteErp });
  const [busca, setBusca] = useState('');
  const [aberta, setAberta] = useState<number | null>(null);

  const tabelas = useMemo(
    () => (dados.data?.tabelas ?? []).filter((t) => casa(t, busca.trim())),
    [dados.data, busca],
  );
  const total = dados.data?.tabelas.length ?? 0;
  const rotas = dados.data?.tabelas.reduce((s, t) => s + t.rotas.length, 0) ?? 0;

  return (
    <div className={embutida ? undefined : 'page'}>
      <header className={embutida ? undefined : 'page-header'}>
        {embutida ? <h2>Tabelas do Sankhya</h2> : <h1>Frete (Sankhya)</h1>}
        <p className="muted">
          Como no ERP: para cada tabela, a rota mais específica para o cliente (parceiro, cidade,
          região, UF) por evento; o frete é a soma dos eventos, pela fórmula ou, sem fórmula,
          conforme a configuração. A tabela só entra se tiver ao menos um evento com
          “Obrigatório?” = Sim. Por transportadora, vale a tabela de menor frete.
        </p>
      </header>

      <div className="aviso-cota" role="note">
        <strong>Somente leitura.</strong> O cadastro de tabelas, rotas e transportadoras é feito no
        Sankhya, em Comercial » Arquivo » Cadastros » Tabelas para cálculo de frete. As alterações
        aparecem aqui em até 10 minutos.
      </div>

      {dados.isLoading ? <p className="muted">Carregando…</p> : null}
      {dados.error ? (
        <p className="error" role="alert">
          Não foi possível ler as tabelas de frete do Sankhya:{' '}
          {apiErrorMessage(dados.error, 'erro inesperado')}
        </p>
      ) : null}

      {dados.data ? (
        <>
          <div className="row" style={{ gap: 12, alignItems: 'center', margin: '12px 0' }}>
            <input
              type="search"
              placeholder="Buscar tabela, transportadora ou cidade"
              aria-label="Buscar"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              style={{ minWidth: 320 }}
            />
            <span className="muted">
              {tabelas.length} de {total} tabelas · {rotas} rotas no ERP
            </span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Tabela</th>
                  <th>Transportadoras</th>
                  <th>Rotas</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {tabelas.map((t) => (
                  <TabelaLinha
                    key={t.nucfr}
                    tabela={t}
                    aberta={aberta === t.nucfr}
                    alternar={() => setAberta(aberta === t.nucfr ? null : t.nucfr)}
                  />
                ))}
                {tabelas.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="muted">
                      Nenhuma tabela encontrada.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </div>
  );
}

function TabelaLinha({
  tabela: t,
  aberta,
  alternar,
}: {
  tabela: TabelaFreteErp;
  aberta: boolean;
  alternar: () => void;
}) {
  return (
    <>
      <tr>
        <td>
          <strong>{t.descricao}</strong> <span className="muted">#{t.nucfr}</span>
          {t.observacao ? <div className="muted">{t.observacao}</div> : null}
        </td>
        <td>
          {t.transportadoras.length ? (
            t.transportadoras.map((x) => (
              <div key={x.codparc} className={x.ativo ? undefined : 'muted'}>
                {x.nome ?? `Parceiro ${x.codparc}`} ({x.codparc}){x.ativo ? '' : ' · inativa'}
              </div>
            ))
          ) : (
            <span className="status-blocked">Sem transportadora: não entra no cálculo</span>
          )}
        </td>
        <td>{t.rotas.length}</td>
        <td>
          {t.rotas.length ? (
            <button type="button" className="btn" onClick={alternar} aria-expanded={aberta}>
              {aberta ? 'Ocultar rotas' : 'Ver rotas'}
            </button>
          ) : null}
        </td>
      </tr>
      {aberta ? (
        <tr>
          <td colSpan={4}>
            <table>
              <thead>
                <tr>
                  <th>Origem</th>
                  <th>Destino</th>
                  <th>Cálculo</th>
                  <th>Mínimo</th>
                  <th>Prazo</th>
                  <th>Obrigatório?</th>
                </tr>
              </thead>
              <tbody>
                {t.rotas.map((r, i) => (
                  <tr key={i}>
                    <td>{origem(r)}</td>
                    <td>{destino(r)}</td>
                    <td>
                      <code>{calculo(r)}</code>
                    </td>
                    <td>{moeda(r.vlrmin)}</td>
                    <td>{r.prazo ?? '—'}</td>
                    <td>{r.obrigatorio ? 'Sim' : 'Não'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </td>
        </tr>
      ) : null}
    </>
  );
}

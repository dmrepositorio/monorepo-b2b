import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { type CheckinRow, checkinFotoUrl, listCheckins } from '../../lib/api';

/** GPS que o app mandou na batida; '0' é ausência no ERP. */
function linkMapa(gps: CheckinRow['gps']): string | null {
  const lat = Number(String(gps?.latitude ?? '').replace(',', '.'));
  const lng = Number(String(gps?.longitude ?? '').replace(',', '.'));
  if (!lat || !lng || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return `https://www.google.com/maps?q=${lat},${lng}`;
}

export default function CheckinsPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-checkins'],
    queryFn: () => listCheckins({ limit: 50 }),
  });

  return (
    <div className="page">
      <header className="page-header">
        <h1>Check-ins</h1>
        <p className="muted">Visitas registradas com foto da fachada</p>
      </header>

      {isLoading ? <p className="muted">Carregando…</p> : null}
      {error ? <p className="error">Não foi possível carregar check-ins.</p> : null}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Data</th>
              <th>Vendedor</th>
              <th>Cliente</th>
              <th>Distância (m)</th>
              <th>Validado</th>
              <th>Justificativa</th>
              <th>Local da batida</th>
              <th>Foto</th>
            </tr>
          </thead>
          <tbody>
            {(data ?? []).map((c) => (
              <tr key={c.codchk}>
                <td>{c.codchk}</td>
                <td>{new Date(c.registrado_em).toLocaleString('pt-BR')}</td>
                <td>
                  {c.vendedor.nome} ({c.vendedor.codvend})
                </td>
                <td>
                  {c.cliente.nome} ({c.cliente.codparc})
                </td>
                <td>{c.distancia_metros ?? '—'}</td>
                <td>{c.validado ? 'Sim' : 'Não'}</td>
                <td>{c.justificativa?.trim() || '—'}</td>
                <td>
                  {linkMapa(c.gps) ? (
                    <a href={linkMapa(c.gps)!} target="_blank" rel="noreferrer">
                      Ver no mapa
                    </a>
                  ) : (
                    '—'
                  )}
                </td>
                <td>
                  {c.foto ? <FotoCheckin codchk={c.codchk} /> : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FotoCheckin({ codchk }: { codchk: number }) {
  const [url, setUrl] = useState<string | null>(null);
  const [falhou, setFalhou] = useState(false);

  useEffect(() => {
    let atual: string | null = null;
    let vivo = true;
    checkinFotoUrl(codchk)
      .then((u) => {
        atual = u;
        if (vivo) setUrl(u);
        else URL.revokeObjectURL(u);
      })
      .catch(() => vivo && setFalhou(true));
    return () => {
      vivo = false;
      if (atual) URL.revokeObjectURL(atual);
    };
  }, [codchk]);

  if (falhou) return <span className="muted">Foto indisponível</span>;
  if (!url) return <span className="muted">…</span>;

  return (
    <a href={url} target="_blank" rel="noreferrer">
      <img className="checkin-foto" src={url} alt={`Fachada do check-in ${codchk}`} />
    </a>
  );
}

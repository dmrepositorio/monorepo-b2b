import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  apiErrorMessage,
  createBanner,
  deleteBanner,
  listBannerSlots,
  listBanners,
  reorderBanners,
  updateBanner,
  type Banner,
} from '../../lib/api';
import { confirmar } from '@/lib/dialogos';

/**
 * Cadastro dos banners da vitrine.
 *
 * A ordem da lista É a ordem da rotação: o primeiro card é o primeiro a
 * aparecer. Por isso mover uma peça manda a sequência inteira do espaço de uma
 * vez (`reorderBanners`) em vez de um PATCH por card — item a item deixaria a
 * rotação embaralhada no meio do caminho.
 *
 * Desligar (`ativo`) tira da vitrine sem apagar: campanha que volta no ano
 * seguinte é reaproveitada. Apagar remove também a arte do bucket.
 */
export default function BannersPage() {
  const qc = useQueryClient();
  const [slot, setSlot] = useState<string>('');
  const [erro, setErro] = useState<string | null>(null);

  const slots = useQuery({ queryKey: ['banner-slots'], queryFn: listBannerSlots });

  const slotAtual = useMemo(
    () => slots.data?.find((s) => s.id === slot) ?? slots.data?.[0],
    [slots.data, slot],
  );
  const slotId = slotAtual?.id ?? '';

  const banners = useQuery({
    queryKey: ['banners', slotId],
    queryFn: () => listBanners(slotId),
    enabled: Boolean(slotId),
  });

  function recarregar() {
    qc.invalidateQueries({ queryKey: ['banners', slotId] });
  }

  function aoFalhar(e: unknown) {
    setErro(apiErrorMessage(e, 'Não foi possível salvar o banner'));
  }

  const enviar = useMutation({
    mutationFn: createBanner,
    onSuccess: () => {
      setErro(null);
      recarregar();
    },
    onError: aoFalhar,
  });

  const alterar = useMutation({
    mutationFn: ({ id, ...dados }: { id: number } & Parameters<typeof updateBanner>[1]) =>
      updateBanner(id, dados),
    onSuccess: recarregar,
    onError: aoFalhar,
  });

  const reordenar = useMutation({
    mutationFn: (ids: number[]) => reorderBanners(slotId, ids),
    onSuccess: recarregar,
    onError: aoFalhar,
  });

  const apagar = useMutation({
    mutationFn: deleteBanner,
    onSuccess: recarregar,
    onError: aoFalhar,
  });

  function mover(lista: Banner[], indice: number, direcao: -1 | 1) {
    const destino = indice + direcao;
    if (destino < 0 || destino >= lista.length) return;
    const ids = lista.map((b) => b.id);
    [ids[indice], ids[destino]] = [ids[destino], ids[indice]];
    reordenar.mutate(ids);
  }

  const lista = banners.data ?? [];
  const ativos = lista.filter((b) => b.ativo).length;

  return (
    <div className="page">
      <header className="page-header row">
        <div>
          <h1>Banners</h1>
          <p className="muted">Artes da vitrine, por espaço, na ordem da rotação</p>
        </div>
      </header>

      {slots.isLoading ? <p className="muted">Carregando espaços…</p> : null}

      {slots.data ? (
        <div className="toolbar card">
          <label>
            Onde aparece
            <select value={slotId} onChange={(e) => setSlot(e.target.value)}>
              {slots.data.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nome}
                </option>
              ))}
            </select>
          </label>
          {slotAtual ? (
            <p className="muted" style={{ margin: 0 }}>
              {slotAtual.descricao} · proporção {slotAtual.proporcao}
              {slotAtual.rotativo
                ? ' · alterna entre as artes ligadas'
                : ' · mostra só a primeira arte ligada'}
            </p>
          ) : null}
        </div>
      ) : null}

      {slotAtual ? (
        <FormularioNovo
          slot={slotAtual.id}
          enviando={enviar.isPending}
          onEnviar={(dados) => enviar.mutate(dados)}
        />
      ) : null}

      {erro ? (
        <p className="card error" role="alert">
          {erro}
        </p>
      ) : null}

      {!slotAtual?.rotativo && ativos > 1 ? (
        <p className="card muted">
          Este espaço não gira: só a primeira arte ligada aparece. As outras{' '}
          {ativos - 1} ficam guardadas.
        </p>
      ) : null}

      {banners.isLoading ? <p className="muted">Carregando banners…</p> : null}

      {banners.data && lista.length === 0 ? (
        <p className="card muted">
          Nenhum banner neste espaço ainda. Envie a primeira arte acima.
        </p>
      ) : null}

      <div className="banner-lista">
        {lista.map((b, i) => (
          <article key={b.id} className="card banner-card">
            <img
              src={b.url}
              alt={b.titulo ?? `Banner ${b.id}`}
              className="banner-preview"
            />

            <div className="banner-info">
              <strong>{b.titulo ?? <span className="muted">Sem título</span>}</strong>
              <p className="muted">
                {b.ativo ? `Posição ${i + 1} da rotação` : 'Desligado'} ·{' '}
                {Math.round(b.bytes / 1024)} kB
                {b.link ? ` · leva para ${b.link}` : ' · sem link'}
              </p>
              <Agenda
                banner={b}
                salvando={alterar.isPending}
                onSalvar={(inicia_em, termina_em) =>
                  alterar.mutate({ id: b.id, inicia_em, termina_em })
                }
              />
            </div>

            <div className="banner-acoes">
              <button
                type="button"
                className="btn"
                disabled={i === 0 || reordenar.isPending}
                onClick={() => mover(lista, i, -1)}
                title="Subir na rotação"
              >
                ↑
              </button>
              <button
                type="button"
                className="btn"
                disabled={i === lista.length - 1 || reordenar.isPending}
                onClick={() => mover(lista, i, 1)}
                title="Descer na rotação"
              >
                ↓
              </button>
              <button
                type="button"
                className="btn"
                disabled={alterar.isPending}
                onClick={() => alterar.mutate({ id: b.id, ativo: !b.ativo })}
              >
                {b.ativo ? 'Desligar' : 'Ligar'}
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={apagar.isPending}
                onClick={async () => {
                  if (
                    await confirmar({
                      titulo: 'Apagar este banner?',
                      descricao: 'A imagem também é apagada do armazenamento. Não dá para desfazer.',
                      acao: 'Apagar',
                      perigo: true,
                    })
                  ) {
                    apagar.mutate(b.id);
                  }
                }}
              >
                Apagar
              </button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

/** `datetime-local` trabalha sem fuso; a API guarda com fuso (ISO). */
function paraCampo(iso: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function paraIso(campo: string) {
  return campo ? new Date(campo).toISOString() : null;
}

function situacao(b: Banner) {
  const agora = Date.now();
  if (!b.ativo) return 'Desligado';
  if (b.inicia_em && new Date(b.inicia_em).getTime() > agora) return 'Agendado';
  if (b.termina_em && new Date(b.termina_em).getTime() <= agora) return 'Saiu do ar';
  return 'No ar';
}

function Agenda({
  banner,
  salvando,
  onSalvar,
}: {
  banner: Banner;
  salvando: boolean;
  onSalvar: (inicia_em: string | null, termina_em: string | null) => void;
}) {
  const [inicia, setInicia] = useState(paraCampo(banner.inicia_em));
  const [termina, setTermina] = useState(paraCampo(banner.termina_em));
  const mudou =
    inicia !== paraCampo(banner.inicia_em) || termina !== paraCampo(banner.termina_em);

  return (
    <div className="toolbar" style={{ marginTop: 8 }}>
      <strong>{situacao(banner)}</strong>
      <label>
        Entra no ar
        <input
          type="datetime-local"
          value={inicia}
          onChange={(e) => setInicia(e.target.value)}
        />
      </label>
      <label>
        Sai do ar
        <input
          type="datetime-local"
          value={termina}
          onChange={(e) => setTermina(e.target.value)}
        />
      </label>
      {mudou ? (
        <button
          type="button"
          className="btn"
          disabled={salvando}
          onClick={() => onSalvar(paraIso(inicia), paraIso(termina))}
        >
          Salvar agenda
        </button>
      ) : null}
    </div>
  );
}

function FormularioNovo({
  slot,
  enviando,
  onEnviar,
}: {
  slot: string;
  enviando: boolean;
  onEnviar: (dados: {
    slot: string;
    imagem: File;
    titulo?: string;
    link?: string;
    inicia_em?: string;
    termina_em?: string;
  }) => void;
}) {
  const arquivoRef = useRef<HTMLInputElement>(null);
  const [titulo, setTitulo] = useState('');
  const [link, setLink] = useState('');
  const [inicia, setInicia] = useState('');
  const [termina, setTermina] = useState('');

  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault();
        const imagem = arquivoRef.current?.files?.[0];
        if (!imagem) return;
        onEnviar({
          slot,
          imagem,
          titulo: titulo.trim() || undefined,
          link: link.trim() || undefined,
          inicia_em: paraIso(inicia) ?? undefined,
          termina_em: paraIso(termina) ?? undefined,
        });
        setTitulo('');
        setLink('');
        setInicia('');
        setTermina('');
        if (arquivoRef.current) arquivoRef.current.value = '';
      }}
    >
      <div className="toolbar">
        <label>
          Imagem
          <input
            ref={arquivoRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            required
          />
        </label>
        <label>
          Título
          <input
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
            maxLength={120}
            placeholder="Descreve a arte (acessibilidade)"
          />
        </label>
        <label>
          Link
          <input
            value={link}
            onChange={(e) => setLink(e.target.value)}
            maxLength={500}
            placeholder="/busca?grupo=… (opcional)"
          />
        </label>
        <label>
          Entra no ar
          <input
            type="datetime-local"
            value={inicia}
            onChange={(e) => setInicia(e.target.value)}
          />
        </label>
        <label>
          Sai do ar
          <input
            type="datetime-local"
            value={termina}
            onChange={(e) => setTermina(e.target.value)}
          />
        </label>
        <button type="submit" className="btn btn-primary" disabled={enviando}>
          {enviando ? 'Enviando…' : 'Cadastrar banner'}
        </button>
      </div>
      <p className="muted" style={{ margin: '8px 0 0' }}>
        JPEG, PNG ou WebP, até 8 MB. Pode cadastrar quantas artes quiser no mesmo
        espaço — elas entram no fim da rotação. Agenda em branco = entra já e
        fica até desligar.
      </p>
    </form>
  );
}

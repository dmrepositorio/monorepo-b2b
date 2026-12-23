import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  apiErrorMessage,
  atualizarPagina,
  criarPagina,
  getPagina,
  removerPagina,
  type SalvarPagina,
} from '../../lib/api';
import { RichEditor } from '../../components/editor/RichEditor';
import { urlDaLoja } from './loja';
import { confirmar } from '@/lib/dialogos';

/** "Política de Trocas" -> "politica-de-trocas". */
function slugDe(texto: string) {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export default function PaginaEditorPage() {
  const { id } = useParams();
  const nova = !id || id === 'nova';
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [titulo, setTitulo] = useState('');
  const [slug, setSlug] = useState('');
  const [slugManual, setSlugManual] = useState(false);
  const [conteudo, setConteudo] = useState('');
  const [publicada, setPublicada] = useState(true);
  const [erro, setErro] = useState('');
  const [salvo, setSalvo] = useState(false);

  const pagina = useQuery({
    queryKey: ['pagina', id],
    queryFn: () => getPagina(Number(id)),
    enabled: !nova,
  });

  useEffect(() => {
    if (!pagina.data) return;
    setTitulo(pagina.data.titulo);
    setSlug(pagina.data.slug);
    setSlugManual(true);
    setConteudo(pagina.data.conteudo);
    setPublicada(pagina.data.publicada);
  }, [pagina.data]);

  const salvar = useMutation({
    mutationFn: (dados: SalvarPagina) => (nova ? criarPagina(dados) : atualizarPagina(Number(id), dados)),
    onSuccess: (p) => {
      qc.invalidateQueries({ queryKey: ['paginas'] });
      qc.setQueryData(['pagina', String(p.id)], p);
      setSalvo(true);
      if (nova) navigate(`/paginas/${p.id}`, { replace: true });
    },
    onError: (e) => setErro(apiErrorMessage(e, 'Não foi possível salvar a página')),
  });

  const remover = useMutation({
    mutationFn: () => removerPagina(Number(id)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['paginas'] });
      navigate('/paginas');
    },
    onError: (e) => setErro(apiErrorMessage(e, 'Não foi possível apagar a página')),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setErro('');
    setSalvo(false);
    salvar.mutate({ titulo: titulo.trim(), slug, conteudo, publicada });
  }

  if (!nova && pagina.isLoading) return <p className="muted">Carregando…</p>;
  if (!nova && pagina.error) return <p className="error" role="alert">{apiErrorMessage(pagina.error)}</p>;

  return (
    <div className="page">
      <header className="page-header row">
        <div>
          <p className="muted">
            <Link to="/paginas">Páginas</Link> / {nova ? 'Nova' : titulo}
          </p>
          <h1>{nova ? 'Nova página' : 'Editar página'}</h1>
        </div>
        {!nova && slug ? (
          <a className="btn" href={urlDaLoja(slug)} target="_blank" rel="noreferrer">
            Ver na loja
          </a>
        ) : null}
      </header>

      <form className="form-card card" onSubmit={onSubmit}>
        <div className="form-grid">
          <label>
            Título *
            <input
              required
              maxLength={160}
              value={titulo}
              onChange={(e) => {
                setTitulo(e.target.value);
                if (!slugManual) setSlug(slugDe(e.target.value));
              }}
            />
          </label>
          <label>
            Endereço na loja *
            <input
              required
              maxLength={80}
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              title="Letras minúsculas, números e hífen"
              value={slug}
              onChange={(e) => {
                setSlugManual(true);
                setSlug(slugDe(e.target.value));
              }}
              placeholder="politica-de-trocas"
            />
            <span className="muted">/{slug || 'endereco'}</span>
          </label>
        </div>

        <label className="inline-check">
          <input type="checkbox" checked={publicada} onChange={(e) => setPublicada(e.target.checked)} />
          Publicada (desmarcada, a página fica só aqui como rascunho)
        </label>

        <RichEditor valor={conteudo} onChange={setConteudo} />

        {erro ? <p className="error" role="alert">{erro}</p> : null}
        {salvo ? <p className="status-ok">Página salva.</p> : null}

        <div className="form-actions">
          {!nova ? (
            <button
              type="button"
              className="btn btn-danger"
              disabled={remover.isPending}
              onClick={async () => {
                const sim = await confirmar({
                  titulo: `Apagar a página "${titulo}"?`,
                  descricao: `O endereço /${slug} deixa de existir. Não dá para desfazer.`,
                  acao: 'Apagar',
                  perigo: true,
                });
                if (sim) remover.mutate();
              }}
            >
              Apagar
            </button>
          ) : null}
          <Link className="btn" to="/paginas">
            Voltar
          </Link>
          <button className="btn btn-primary" type="submit" disabled={salvar.isPending}>
            {salvar.isPending ? 'Salvando…' : 'Salvar'}
          </button>
        </div>
      </form>
    </div>
  );
}

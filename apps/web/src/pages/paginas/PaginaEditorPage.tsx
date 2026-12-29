import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiErrorMessage } from '../../lib/api';
import {
  atualizarPagina,
  criarPagina,
  getPagina,
  removerPagina,
  type SalvarPagina,
} from '../../lib/paginas.api';
import { RichEditor } from '../../components/editor/RichEditor';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { urlDaLoja } from './loja';
import { confirmar } from '@/lib/dialogos';

/** "Política de Trocas" -> "politica-de-trocas". */
function slugDe(texto: string) {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

async function pedirApagar(titulo: string, slug: string) {
  return confirmar({
    titulo: `Apagar a página "${titulo}"?`,
    descricao: `O endereço /${slug} deixa de existir. Não dá para desfazer.`,
    acao: 'Apagar',
    perigo: true,
  });
}

/** Interruptor "mostrar no rodapé" e, quando ligado, a ordem. */
function ControleRodape({
  noRodape,
  setNoRodape,
  ordem,
  setOrdem,
}: {
  noRodape: boolean;
  setNoRodape: (v: boolean) => void;
  ordem: number;
  setOrdem: (v: number) => void;
}) {
  return (
    <>
      <div className="switch-row">
        <Switch id="rodape" checked={noRodape} onCheckedChange={setNoRodape} />
        <Label htmlFor="rodape">Mostrar no rodapé da loja</Label>
      </div>
      {noRodape ? (
        <div className="campo campo-estreito">
          <Label htmlFor="ordem">Ordem no rodapé</Label>
          <Input
            id="ordem"
            type="number"
            min={0}
            max={32767}
            value={ordem}
            onChange={(e) => setOrdem(Math.max(0, Number(e.target.value) || 0))}
          />
          <span className="muted">Menor aparece primeiro.</span>
        </div>
      ) : null}
    </>
  );
}

/** Escapa texto para interpolar com segurança no HTML da prévia. */
function escaparHtml(texto: string) {
  return texto.replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string,
  );
}

/**
 * Prévia do conteúdo antes de publicar. O editor aceita colar HTML cru e o
 * servidor só sanitiza ao salvar; renderizar esse HTML direto (innerHTML) na
 * sessão do admin deixaria `<script>` e `on*` rodarem ANTES de salvar. Por isso
 * a prévia vai num iframe com `sandbox` vazio — sem `allow-scripts` e de origem
 * opaca: o HTML aparece, mas nada ali executa JavaScript.
 */
function PaginaPrevia({ titulo, conteudo }: { titulo: string; conteudo: string }) {
  const doc =
    '<!doctype html><html lang="pt-br"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<style>body{font:15px/1.6 system-ui,sans-serif;color:#1a1a1a;margin:16px}' +
    'img{max-width:100%;height:auto}</style></head><body>' +
    `<h2>${escaparHtml(titulo || 'Sem título')}</h2>${conteudo}</body></html>`;
  return (
    <section className="pagina-previa card" role="region" aria-label="Prévia da página">
      <iframe
        className="pagina-previa-frame"
        title="Prévia da página"
        sandbox=""
        referrerPolicy="no-referrer"
        srcDoc={doc}
      />
    </section>
  );
}

/** Apagar (só em página existente), Voltar e Salvar, no rodapé do formulário. */
function AcoesEditor({
  nova,
  salvando,
  removendo,
  onApagar,
}: {
  nova: boolean;
  salvando: boolean;
  removendo: boolean;
  onApagar: () => void;
}) {
  return (
    <div className="form-actions">
      {!nova ? (
        <Button type="button" variant="destructive" disabled={removendo} onClick={onApagar}>
          Apagar
        </Button>
      ) : null}
      <Button asChild variant="outline">
        <Link to="/paginas">Voltar</Link>
      </Button>
      <Button type="submit" disabled={salvando}>
        {salvando ? 'Salvando…' : 'Salvar'}
      </Button>
    </div>
  );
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
  const [noRodape, setNoRodape] = useState(false);
  const [ordem, setOrdem] = useState(0);
  const [previa, setPrevia] = useState(false);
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
    setNoRodape(pagina.data.no_rodape);
    setOrdem(pagina.data.ordem);
  }, [pagina.data]);

  const salvar = useMutation({
    mutationFn: (dados: SalvarPagina) =>
      nova ? criarPagina(dados) : atualizarPagina(Number(id), dados),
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
    salvar.mutate({ titulo: titulo.trim(), slug, conteudo, publicada, no_rodape: noRodape, ordem });
  }

  if (!nova && pagina.isLoading) return <p className="muted">Carregando…</p>;
  if (!nova && pagina.error)
    return (
      <p className="error" role="alert">
        {apiErrorMessage(pagina.error)}
      </p>
    );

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
          <Button asChild variant="outline">
            <a href={urlDaLoja(slug)} target="_blank" rel="noreferrer">
              Ver na loja
            </a>
          </Button>
        ) : null}
      </header>

      <form className="form-card card" onSubmit={onSubmit}>
        <div className="form-grid">
          <div className="campo">
            <Label htmlFor="titulo">Título *</Label>
            <Input
              id="titulo"
              required
              maxLength={160}
              value={titulo}
              onChange={(e) => {
                setTitulo(e.target.value);
                if (!slugManual) setSlug(slugDe(e.target.value));
              }}
            />
          </div>
          <div className="campo">
            <Label htmlFor="slug">Endereço na loja *</Label>
            <Input
              id="slug"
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
          </div>
        </div>

        <div className="switch-row">
          <Switch id="publicada" checked={publicada} onCheckedChange={setPublicada} />
          <Label htmlFor="publicada">
            Publicada <span className="muted">(desmarcada, fica só aqui como rascunho)</span>
          </Label>
        </div>

        <ControleRodape
          noRodape={noRodape}
          setNoRodape={setNoRodape}
          ordem={ordem}
          setOrdem={setOrdem}
        />

        <RichEditor valor={conteudo} onChange={setConteudo} />

        <div>
          <Button type="button" variant="outline" onClick={() => setPrevia((v) => !v)}>
            {previa ? 'Ocultar prévia' : 'Pré-visualizar'}
          </Button>
        </div>
        {previa ? <PaginaPrevia titulo={titulo} conteudo={conteudo} /> : null}

        {erro ? (
          <p className="error" role="alert">
            {erro}
          </p>
        ) : null}
        {salvo ? <p className="status-ok">Página salva.</p> : null}

        <AcoesEditor
          nova={nova}
          salvando={salvar.isPending}
          removendo={remover.isPending}
          onApagar={async () => {
            if (await pedirApagar(titulo, slug)) remover.mutate();
          }}
        />
      </form>
    </div>
  );
}

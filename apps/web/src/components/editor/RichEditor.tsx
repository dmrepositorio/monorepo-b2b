import { useEffect, useState, type ReactNode } from 'react';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import TextAlign from '@tiptap/extension-text-align';
import Highlight from '@tiptap/extension-highlight';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import { TableKit } from '@tiptap/extension-table';
import { TextStyleKit } from '@tiptap/extension-text-style';
import './rich-editor.css';
import { perguntar } from '@/lib/dialogos';

const FONTES = [
  { label: 'Fonte padrão', valor: '' },
  { label: 'Sans-serif', valor: 'Inter, Arial, sans-serif' },
  { label: 'Serifada', valor: 'Georgia, serif' },
  { label: 'Monoespaçada', valor: 'ui-monospace, monospace' },
];

const TAMANHOS = ['', '12px', '14px', '16px', '18px', '20px', '24px', '30px', '36px'];

/**
 * Editor de texto completo das páginas da loja (TipTap): títulos, fonte,
 * tamanho, cor, marca-texto, alinhamento, listas, citação, código, link,
 * imagem por URL, tabela e o HTML cru para quem precisar colar algo pronto.
 * A API limpa o HTML ao gravar (sanitize-html).
 */
export function RichEditor({ valor, onChange }: { valor: string; onChange: (html: string) => void }) {
  const [codigo, setCodigo] = useState(false);
  const [html, setHtml] = useState(valor);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        link: { openOnClick: false, autolink: true, HTMLAttributes: { rel: 'noopener', target: null } },
      }),
      TextStyleKit,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Highlight.configure({ multicolor: true }),
      Subscript,
      Superscript,
      Image,
      TableKit.configure({ table: { resizable: true } }),
    ],
    content: valor,
    // Cria o editor só depois de a tela montar. Criado durante o desenho, o
    // TipTap o destrói 1 ms depois se a montagem atrasar, e ela atrasa: a tela
    // vem por lazy/Suspense (router.tsx).
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    onUpdate: ({ editor: e }) => onChange(e.getHTML()),
  });

  // Conteúdo carregado depois (edição): troca sem disparar onUpdate.
  useEffect(() => {
    if (editor && valor !== editor.getHTML() && !editor.isFocused) {
      editor.commands.setContent(valor, { emitUpdate: false });
    }
  }, [editor, valor]);

  if (!editor) return null;

  function alternarCodigo() {
    if (!editor) return;
    if (codigo) {
      editor.commands.setContent(html, { emitUpdate: true });
    } else {
      setHtml(editor.getHTML());
    }
    setCodigo(!codigo);
  }

  return (
    <div className="rich-editor">
      <Barra editor={editor} codigo={codigo} onCodigo={alternarCodigo} />
      {codigo ? (
        <textarea
          className="rich-editor-html"
          value={html}
          spellCheck={false}
          onChange={(e) => {
            setHtml(e.target.value);
            onChange(e.target.value);
          }}
        />
      ) : (
        <EditorContent editor={editor} className="rich-editor-area pagina-conteudo" />
      )}
    </div>
  );
}

function Barra({ editor, codigo, onCodigo }: { editor: Editor; codigo: boolean; onCodigo: () => void }) {
  const c = () => editor.chain().focus();
  const naTabela = editor.isActive('table');

  const bloco = editor.isActive('heading', { level: 1 })
    ? 'h1'
    : editor.isActive('heading', { level: 2 })
      ? 'h2'
      : editor.isActive('heading', { level: 3 })
        ? 'h3'
        : editor.isActive('heading', { level: 4 })
          ? 'h4'
          : 'p';

  async function link() {
    const atual = editor.getAttributes('link').href as string | undefined;
    const r = await perguntar({
      titulo: atual ? 'Editar link' : 'Inserir link',
      acao: 'Aplicar',
      campos: [
        {
          nome: 'url',
          rotulo: 'Endereço do link',
          inicial: atual ?? 'https://',
          ajuda: atual ? 'Deixe vazio para remover o link.' : undefined,
        },
      ],
    });
    if (!r || editor.isDestroyed) return;
    if (!r.url || r.url === 'https://') c().extendMarkRange('link').unsetLink().run();
    else c().extendMarkRange('link').setLink({ href: r.url }).run();
  }

  async function imagem() {
    const r = await perguntar({
      titulo: 'Inserir imagem',
      acao: 'Inserir',
      campos: [
        { nome: 'src', rotulo: 'Endereço (URL) da imagem', inicial: 'https://' },
        { nome: 'alt', rotulo: 'Descrição da imagem', ajuda: 'Lida por leitores de tela e mostrada se a imagem não abrir.' },
      ],
    });
    if (!r?.src || r.src === 'https://' || editor.isDestroyed) return;
    c().setImage({ src: r.src, alt: r.alt }).run();
  }

  return (
    <div className="rich-toolbar" role="toolbar" aria-label="Formatação">
      <Grupo>
        <B titulo="Desfazer" onClick={() => c().undo().run()} desligado={codigo || !editor.can().undo()}>↶</B>
        <B titulo="Refazer" onClick={() => c().redo().run()} desligado={codigo || !editor.can().redo()}>↷</B>
      </Grupo>
      <Grupo>
        <select
          title="Estilo do parágrafo"
          value={bloco}
          disabled={codigo}
          onChange={(e) => {
            const v = e.target.value;
            if (v === 'p') c().setParagraph().run();
            else c().setHeading({ level: Number(v[1]) as 1 | 2 | 3 | 4 }).run();
          }}
        >
          <option value="p">Parágrafo</option>
          <option value="h1">Título 1</option>
          <option value="h2">Título 2</option>
          <option value="h3">Título 3</option>
          <option value="h4">Título 4</option>
        </select>
        <select
          title="Fonte"
          disabled={codigo}
          value={(editor.getAttributes('textStyle').fontFamily as string) ?? ''}
          onChange={(e) =>
            e.target.value ? c().setFontFamily(e.target.value).run() : c().unsetFontFamily().run()
          }
        >
          {FONTES.map((f) => (
            <option key={f.label} value={f.valor}>
              {f.label}
            </option>
          ))}
        </select>
        <select
          title="Tamanho"
          disabled={codigo}
          value={(editor.getAttributes('textStyle').fontSize as string) ?? ''}
          onChange={(e) => (e.target.value ? c().setFontSize(e.target.value).run() : c().unsetFontSize().run())}
        >
          {TAMANHOS.map((t) => (
            <option key={t} value={t}>
              {t ? t.replace('px', '') : 'Tamanho'}
            </option>
          ))}
        </select>
      </Grupo>
      <Grupo>
        <B titulo="Negrito" ativo={editor.isActive('bold')} desligado={codigo} onClick={() => c().toggleBold().run()}>
          <b>B</b>
        </B>
        <B titulo="Itálico" ativo={editor.isActive('italic')} desligado={codigo} onClick={() => c().toggleItalic().run()}>
          <i>I</i>
        </B>
        <B titulo="Sublinhado" ativo={editor.isActive('underline')} desligado={codigo} onClick={() => c().toggleUnderline().run()}>
          <u>U</u>
        </B>
        <B titulo="Tachado" ativo={editor.isActive('strike')} desligado={codigo} onClick={() => c().toggleStrike().run()}>
          <s>S</s>
        </B>
        <B titulo="Subscrito" ativo={editor.isActive('subscript')} desligado={codigo} onClick={() => c().toggleSubscript().run()}>
          x₂
        </B>
        <B titulo="Sobrescrito" ativo={editor.isActive('superscript')} desligado={codigo} onClick={() => c().toggleSuperscript().run()}>
          x²
        </B>
        <B titulo="Código" ativo={editor.isActive('code')} desligado={codigo} onClick={() => c().toggleCode().run()}>
          {'</>'}
        </B>
      </Grupo>
      <Grupo>
        <label className="rich-cor" title="Cor do texto">
          A
          <input
            type="color"
            disabled={codigo}
            value={(editor.getAttributes('textStyle').color as string) ?? '#000000'}
            onChange={(e) => c().setColor(e.target.value).run()}
          />
        </label>
        <label className="rich-cor rich-cor-fundo" title="Marca-texto">
          ▌
          <input
            type="color"
            disabled={codigo}
            value={(editor.getAttributes('highlight').color as string) ?? '#fff59d'}
            onChange={(e) => c().setHighlight({ color: e.target.value }).run()}
          />
        </label>
        <B titulo="Tirar cor e marca-texto" desligado={codigo} onClick={() => c().unsetColor().unsetHighlight().run()}>
          ⌀
        </B>
      </Grupo>
      <Grupo>
        {(['left', 'center', 'right', 'justify'] as const).map((a) => (
          <B
            key={a}
            titulo={{ left: 'Alinhar à esquerda', center: 'Centralizar', right: 'Alinhar à direita', justify: 'Justificar' }[a]}
            ativo={editor.isActive({ textAlign: a })}
            desligado={codigo}
            onClick={() => c().setTextAlign(a).run()}
          >
            {{ left: '⇤', center: '↔', right: '⇥', justify: '☰' }[a]}
          </B>
        ))}
      </Grupo>
      <Grupo>
        <B titulo="Lista" ativo={editor.isActive('bulletList')} desligado={codigo} onClick={() => c().toggleBulletList().run()}>
          •≡
        </B>
        <B titulo="Lista numerada" ativo={editor.isActive('orderedList')} desligado={codigo} onClick={() => c().toggleOrderedList().run()}>
          1.≡
        </B>
        <B titulo="Citação" ativo={editor.isActive('blockquote')} desligado={codigo} onClick={() => c().toggleBlockquote().run()}>
          ❝
        </B>
        <B titulo="Bloco de código" ativo={editor.isActive('codeBlock')} desligado={codigo} onClick={() => c().toggleCodeBlock().run()}>
          {'{ }'}
        </B>
        <B titulo="Linha divisória" desligado={codigo} onClick={() => c().setHorizontalRule().run()}>
          ―
        </B>
      </Grupo>
      <Grupo>
        <B titulo="Link" ativo={editor.isActive('link')} desligado={codigo} onClick={link}>
          🔗
        </B>
        <B titulo="Imagem (URL)" desligado={codigo} onClick={imagem}>
          🖼
        </B>
        <B
          titulo="Inserir tabela"
          desligado={codigo}
          onClick={() => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
        >
          ▦
        </B>
        <B titulo="Limpar formatação" desligado={codigo} onClick={() => c().unsetAllMarks().clearNodes().run()}>
          Tx
        </B>
        <B titulo="Ver/editar HTML" ativo={codigo} onClick={onCodigo}>
          HTML
        </B>
      </Grupo>
      {naTabela && !codigo ? (
        <Grupo>
          <B titulo="Linha acima" onClick={() => c().addRowBefore().run()}>+Linha↑</B>
          <B titulo="Linha abaixo" onClick={() => c().addRowAfter().run()}>+Linha↓</B>
          <B titulo="Coluna à esquerda" onClick={() => c().addColumnBefore().run()}>+Col←</B>
          <B titulo="Coluna à direita" onClick={() => c().addColumnAfter().run()}>+Col→</B>
          <B titulo="Apagar linha" onClick={() => c().deleteRow().run()}>−Linha</B>
          <B titulo="Apagar coluna" onClick={() => c().deleteColumn().run()}>−Col</B>
          <B titulo="Juntar/separar células" onClick={() => c().mergeOrSplit().run()}>Juntar</B>
          <B titulo="Cabeçalho" onClick={() => c().toggleHeaderRow().run()}>Cab.</B>
          <B titulo="Apagar tabela" onClick={() => c().deleteTable().run()}>✕Tabela</B>
        </Grupo>
      ) : null}
    </div>
  );
}

function Grupo({ children }: { children: ReactNode }) {
  return <div className="rich-grupo">{children}</div>;
}

function B({
  titulo,
  ativo,
  desligado,
  onClick,
  children,
}: {
  titulo: string;
  ativo?: boolean;
  desligado?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={titulo}
      aria-label={titulo}
      aria-pressed={ativo}
      className={ativo ? 'ativo' : undefined}
      disabled={desligado}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

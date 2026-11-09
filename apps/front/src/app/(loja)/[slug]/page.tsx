import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { apiServer } from '@/lib/api/server';

type Pagina = { slug: string; titulo: string; conteudo: string; updated_at: string };

/**
 * Páginas institucionais criadas no painel (menu "Páginas"): /privacidade e
 * as que vierem. As rotas fixas da loja têm prioridade sobre este segmento.
 * O HTML já chega limpo — a API passa o sanitize-html ao gravar.
 */
async function buscar(slug: string): Promise<Pagina | null> {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return null;
  try {
    return await apiServer<Pagina>(`/paginas/publica/${slug}`, { token: null, timeoutMs: 5_000 });
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const pagina = await buscar((await params).slug);
  return pagina ? { title: pagina.titulo } : {};
}

export default async function PaginaInstitucional({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const pagina = await buscar((await params).slug);
  if (!pagina) notFound();

  return (
    <main className="container-b2b py-10 loja:py-12">
      <h1 className="max-w-[30ch] text-[28px] font-extrabold tracking-tight text-ink">
        {pagina.titulo}
      </h1>
      <article
        className="pagina-conteudo mt-6 max-w-[78ch]"
        dangerouslySetInnerHTML={{ __html: pagina.conteudo }}
      />
    </main>
  );
}

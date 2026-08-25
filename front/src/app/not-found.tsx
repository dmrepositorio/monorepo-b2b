import Link from 'next/link';

/**
 * 404 do App Router.
 *
 * Além de ser a tela que o visitante vê num código de produto inexistente, ela
 * precisa existir para o build passar: sem um `not-found` do App Router, o Next
 * 15 tenta exportar o `/_error` do pages router e quebra procurando um
 * `pages-manifest.json` que nunca foi gerado.
 */
export default function NaoEncontrado() {
  return (
    <main className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-6 text-center">
      <span className="font-mono text-xs font-semibold tracking-[0.22em] text-accent">
        ERRO 404
      </span>
      <h1 className="text-2xl font-extrabold tracking-tight text-ink">
        Não encontramos esta página
      </h1>
      <p className="max-w-md text-sm text-muted">
        O link pode estar velho, ou a peça pode ter saído de linha.
      </p>
      <Link
        href="/"
        className="mt-2 inline-flex h-11 items-center rounded-xl bg-accent px-5 text-sm font-bold text-white transition hover:brightness-95"
      >
        Voltar ao catálogo
      </Link>
    </main>
  );
}

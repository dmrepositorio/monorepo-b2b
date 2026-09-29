import Link from 'next/link';

export function PromoBar() {
  return (
    <div className="bg-[#141a26] text-[11px] text-white/70 sm:text-[12px]">
      <div className="mx-auto flex max-w-container items-center justify-between gap-3 px-4 py-2 loja:px-6">
        <p className="min-w-0 truncate">Entrega para o varejo em todo o Brasil</p>
        <div className="flex shrink-0 gap-3 text-white/85 sm:gap-4">
          <Link href="/entrar" className="hover:text-white">
            Entrar
          </Link>
          <Link href="/" className="hidden hover:text-white sm:inline">
            Ajuda
          </Link>
          <Link
            href="/entrar?next=%2Fpedidos"
            className="hidden hover:text-white sm:inline"
          >
            Meus pedidos
          </Link>
        </div>
      </div>
    </div>
  );
}

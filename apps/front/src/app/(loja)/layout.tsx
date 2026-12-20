import { Suspense, type ReactNode } from 'react';
import { Header } from '@/components/layout/Header';
import { PromoBar } from '@/components/layout/PromoBar';
import { SearchBarSlot } from '@/components/layout/SearchBarSlot';
import { Footer } from '@/components/layout/Footer';
import { HelpFab } from '@/components/layout/HelpFab';
import { BarraPedido } from '@/components/layout/BarraPedido';
import { PopupLoja } from '@/components/layout/PopupLoja';
import { carregarMarca } from '@/lib/api/marca';

export default async function LojaLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { textos } = await carregarMarca();
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <PromoBar aviso={textos.avisoTopo} />
      <Header />
      <Suspense fallback={<div className="h-[62px] bg-dark loja:h-[70px]" />}>
        <SearchBarSlot />
      </Suspense>
      <div className="flex-1">{children}</div>
      <Footer />
      <BarraPedido />
      <HelpFab />
      <Suspense fallback={null}>
        <PopupLoja />
      </Suspense>
    </div>
  );
}

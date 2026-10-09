import {
  Headset,
  Package,
  ShieldCheck,
  Truck,
} from '@phosphor-icons/react/dist/ssr';

const ITENS = [
  { Icone: Truck, titulo: 'Entrega para o varejo', texto: 'Oficina, frota e loja' },
  { Icone: Package, titulo: 'Troca ágil', texto: 'Política comercial PJ' },
  { Icone: Headset, titulo: 'Atendimento', texto: 'Seg–sex 8h–18h · sáb 8h–12h' },
  { Icone: ShieldCheck, titulo: 'Peças de linha', texto: 'Marcas que o varejo já vende' },
] as const;

export function FaixaConfianca() {
  return (
    <section
      aria-label="Compromissos"
      className="grid gap-6 py-2 sm:grid-cols-2 loja:grid-cols-4"
    >
      {ITENS.map(({ Icone, titulo, texto }) => (
        <div key={titulo} className="flex flex-col items-center gap-1.5 text-center">
          <Icone size={26} className="text-ink-2" />
          <h3 className="text-[14px] font-bold text-ink">{titulo}</h3>
          <p className="max-w-[180px] text-[12px] text-muted">{texto}</p>
        </div>
      ))}
    </section>
  );
}

export function FaqPdp() {
  return (
    <section className="mt-12">
      <h2 className="mb-2 text-center text-[18px] font-extrabold tracking-tight text-ink">
        Perguntas frequentes
      </h2>
      <details className="border-b border-line">
        <summary className="flex h-12 cursor-pointer list-none items-center justify-between text-[13px] font-semibold text-ink [&::-webkit-details-marker]:hidden">
          Como vejo o preço?
          <span aria-hidden className="text-muted">▾</span>
        </summary>
        <p className="pb-3 text-[13px] leading-relaxed text-ink-2">
          Entre com a conta PJ. A tabela vem do ERP do seu CNPJ — sem sessão o
          catálogo não mostra valor.
        </p>
      </details>
      <details className="border-b border-line">
        <summary className="flex h-12 cursor-pointer list-none items-center justify-between text-[13px] font-semibold text-ink">
          Posso buscar pela placa?
          <span aria-hidden className="text-muted">▾</span>
        </summary>
        <p className="pb-3 text-[13px] leading-relaxed text-ink-2">
          Sim, depois do login. A consulta de placa é por chamada. Deslogado
          dá para filtrar por montadora na busca.
        </p>
      </details>
      <details className="border-b border-line">
        <summary className="flex h-12 cursor-pointer list-none items-center justify-between text-[13px] font-semibold text-ink">
          Como funciona a troca?
          <span aria-hidden className="text-muted">▾</span>
        </summary>
        <p className="pb-3 text-[13px] leading-relaxed text-ink-2">
          Troca segue a política comercial PJ. Abra Garantia no menu depois de
          entrar.
        </p>
      </details>
    </section>
  );
}

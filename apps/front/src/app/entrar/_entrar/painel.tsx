import type { ReactNode } from 'react';
import { FlagCheckered } from '@phosphor-icons/react/dist/ssr';
import { Footer } from '@/components/layout/Footer';
import { carregarMarca } from '@/lib/api/marca';
import { InicialMarca } from '@/components/layout/LogoMarca';

/**
 * Chrome da área de login: fundo escuro, faixas laranja em skewX(-14deg),
 * coluna de marca e o card (children) à direita.
 *
 * Não há foto de campanha na API — o fundo fica no token `dark-2`.
 */
export async function PainelEntrar({ children }: { children: ReactNode }) {
  const { nome, slogan, textos, propria, recursos } = await carregarMarca();
  const soVendedor = recursos.acesso_cliente === false;
  // O h1 do design quebra depois da vírgula ("Peça hoje,<br>receba amanhã").
  const [linha1, linha2] = textos.login.titulo.split(/,\s+([\s\S]+)/);
  return (
    <div className="flex min-h-screen flex-col bg-dark-2">
      <div className="relative flex flex-1 items-center overflow-hidden">
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
          {/* Duas faixas em skewX(-14deg). Sem foto de campanha na API. */}
          <div className="absolute left-[3%] top-[-25%] h-[150%] w-[64px] origin-top bg-accent [transform:skewX(-14deg)]" />
          <div className="absolute left-[calc(3%+76px)] top-[-25%] h-[150%] w-[16px] origin-top bg-accent/50 [transform:skewX(-14deg)]" />
        </div>

        <div className="relative z-10 mx-auto grid w-full max-w-container items-center gap-10 px-6 py-12 loja:grid-cols-[1fr_440px] loja:gap-16">
          <div className="text-white">
            <div className="mb-8 flex items-center gap-3">
              {/* Bandeira quadriculada é da Social; outra empresa leva a inicial. */}
              {propria ? (
                <InicialMarca nome={nome} />
              ) : (
                <span className="flex size-[42px] items-center justify-center rounded-[10px] bg-accent">
                  <FlagCheckered size={22} weight="fill" />
                </span>
              )}
              <span className="leading-none">
                <span className="block text-[20px] font-black italic uppercase tracking-[-0.01em]">
                  {nome}
                </span>
                <span className="mt-0.5 block text-[9.5px] font-bold uppercase tracking-[0.15em] text-white/55">
                  {slogan}
                </span>
              </span>
            </div>
            <p className="font-mono text-[11px] font-bold uppercase tracking-[0.20em] text-accent">
              {soVendedor ? 'Portal do vendedor' : 'Área do cliente PJ'}
            </p>
            <h1 className="mt-3 text-[36px] font-black italic uppercase leading-[1.05] tracking-[-0.01em] loja:text-[42px]">
              {linha2 ? (
                <>
                  {linha1},
                  <br />
                  {linha2}
                </>
              ) : (
                textos.login.titulo
              )}
            </h1>
            <p className="mt-4 max-w-[420px] text-[14px] leading-relaxed text-white/65">
              {soVendedor
                ? 'Entre para atender a sua carteira, montar pedidos e acompanhar as suas metas.'
                : textos.login.texto}
            </p>
          </div>

          <div className="w-full loja:w-[440px]">{children}</div>
        </div>
      </div>

      <Footer variant="short" />
    </div>
  );
}

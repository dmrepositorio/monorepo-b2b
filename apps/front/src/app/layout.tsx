import type { Metadata } from 'next';
import type { CSSProperties, ReactNode } from 'react';
import localFont from 'next/font/local';
import { getSession } from '@/features/auth/session';
import { projetarSessaoPublica } from '@/features/auth/session-publica';
import { SessionProvider } from '@/features/auth/session-provider';
import { CartProvider } from '@/features/cart/cart-provider';
import { carregarMarca } from '@/lib/api/marca';
import { canaisRgb } from '@/lib/api/marca-padrao';
import { MarcaProvider } from '@/features/marca/marca-provider';
import './globals.css';

// Fontes embutidas no repositório (next/font/local) para não depender de
// download do Google Fonts durante o build Docker em produção.
const archivo = localFont({
  src: [
    {
      path: './fonts/archivo-latin-normal.woff2',
      weight: '400 900',
      style: 'normal',
    },
    {
      path: './fonts/archivo-latin-italic.woff2',
      weight: '400 900',
      style: 'italic',
    },
  ],
  variable: '--font-archivo',
  display: 'swap',
});

const ibmPlexMono = localFont({
  src: [
    {
      path: './fonts/ibm-plex-mono-500.woff2',
      weight: '500',
      style: 'normal',
    },
    {
      path: './fonts/ibm-plex-mono-600.woff2',
      weight: '600',
      style: 'normal',
    },
    {
      path: './fonts/ibm-plex-mono-700.woff2',
      weight: '700',
      style: 'normal',
    },
  ],
  variable: '--font-ibm-plex-mono',
  display: 'swap',
});

export async function generateMetadata(): Promise<Metadata> {
  const marca = await carregarMarca();
  return {
    title: { default: marca.nome, template: `%s · ${marca.nome}` },
    description: marca.descricao,
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  const [sessao, marca] = await Promise.all([getSession(), carregarMarca()]);
  const sessaoInicial = projetarSessaoPublica(sessao);

  return (
    <html
      lang="pt-BR"
      className={`${archivo.variable} ${ibmPlexMono.variable}`}
      // Cores da marca configuradas no painel; o Tailwind lê estas variáveis.
      style={
        {
          '--cor-primaria': canaisRgb(marca.corPrimaria),
          '--cor-escura': canaisRgb(marca.corEscura),
        } as CSSProperties
      }
    >
      <body className="min-h-screen bg-bg font-sans text-[14px] text-ink antialiased">
        <MarcaProvider
          logoUrl={marca.logoUrl}
          nome={marca.nome}
          propria={marca.propria}
          recursos={marca.recursos}
        >
          <SessionProvider initialSessao={sessaoInicial}>
            <CartProvider>{children}</CartProvider>
          </SessionProvider>
        </MarcaProvider>
      </body>
    </html>
  );
}

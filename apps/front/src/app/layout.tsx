import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Archivo, IBM_Plex_Mono } from 'next/font/google';
import { getSession } from '@/features/auth/session';
import { SessionProvider } from '@/features/auth/session-provider';
import { CartProvider } from '@/features/cart/cart-provider';
import { carregarMarca } from '@/lib/api/marca';
import { MarcaProvider } from '@/features/marca/marca-provider';
import './globals.css';

const archivo = Archivo({
  subsets: ['latin', 'latin-ext'],
  weight: ['400', '500', '600', '700', '800', '900'],
  style: ['normal', 'italic'],
  variable: '--font-archivo',
  display: 'swap',
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-ibm-plex-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: {
    default: 'Social Distribuidora',
    template: '%s · Social Distribuidora',
  },
  description: 'Peças e acessórios — área do cliente PJ',
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  const [sessao, marca] = await Promise.all([getSession(), carregarMarca()]);

  return (
    <html
      lang="pt-BR"
      className={`${archivo.variable} ${ibmPlexMono.variable}`}
    >
      <body className="min-h-screen bg-bg font-sans text-[14px] text-ink antialiased">
        <MarcaProvider logoUrl={marca.logoUrl}>
          <SessionProvider initialSessao={sessao}>
            <CartProvider>{children}</CartProvider>
          </SessionProvider>
        </MarcaProvider>
      </body>
    </html>
  );
}

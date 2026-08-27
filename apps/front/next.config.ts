import path from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  // Build de produção e `next dev` NÃO podem dividir a mesma pasta: um
  // sobrescreve o `.next` do outro e o servidor de dev passa a responder 500
  // com "Cannot find module for page". Os targets de build/start do Nx setam
  // NEXT_DIST_DIR, então cada um fica na sua.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // `@phosphor-icons/react` é um barrel com milhares de ícones. Sem isto, o dev
  // entrega o pacote inteiro ao browser a cada rota (23 arquivos importam dele)
  // e a navegação demora uma eternidade. Com o optimize, o Next reescreve cada
  // import para o módulo do ícone específico.
  experimental: {
    optimizePackageImports: ['@phosphor-icons/react'],
  },
  // O front agora é um pacote do workspace, então as dependências ficam no
  // node_modules da raiz. O tracing precisa alcançar o monorepo inteiro — se
  // apontar só para esta pasta, o build de produção sai sem os arquivos que
  // vivem lá em cima.
  outputFileTracingRoot: path.join(__dirname, '../..'),
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'storage-s3.socialdistribuidora.com.br',
      },
    ],
  },
};

export default nextConfig;

import path from 'node:path';
import type { NextConfig } from 'next';

export const STORE_CSP_REPORT_ONLY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://sdk.mercadopago.com https://http2.mlstatic.com",
  "style-src 'self' 'unsafe-inline'",
  // Qualquer https: o armazenamento das fotos é configurado por empresa no
  // painel (Configurações → Integrações), então o host não é fixo.
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https://api.mercadopago.com https://api.mercadolibre.com https://sdk.mercadopago.com https://events.mercadopago.com",
  "frame-src 'self' https://*.mercadopago.com https://*.mercadopago.com.br https://*.mercadolibre.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const SECURITY_HEADERS = [
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=31536000; includeSubDomains',
  },
  {
    key: 'X-Content-Type-Options',
    value: 'nosniff',
  },
  {
    key: 'X-Frame-Options',
    value: 'DENY',
  },
  {
    key: 'Referrer-Policy',
    value: 'strict-origin-when-cross-origin',
  },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  },
  {
    key: 'Content-Security-Policy-Report-Only',
    value: STORE_CSP_REPORT_ONLY,
  },
];

const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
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
  async headers() {
    return [
      {
        source: '/:path*',
        headers: SECURITY_HEADERS,
      },
    ];
  },
};

export default nextConfig;

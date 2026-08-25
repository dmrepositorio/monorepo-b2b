import path from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Evita o Next achar que a raiz é o monorepo (há lockfile na pasta de cima).
  outputFileTracingRoot: path.join(__dirname),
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

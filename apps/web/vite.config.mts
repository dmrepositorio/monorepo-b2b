/// <reference types='vitest' />
import path from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { nxViteTsPaths } from '@nx/vite/plugins/nx-tsconfig-paths.plugin';

const monorepoRoot = path.resolve(import.meta.dirname, '../..');

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, monorepoRoot, '');
  const apiPort = env.B2B_API_PORT || env.PORT || '8001';
  const webPort = Number(env.B2B_WEB_PORT || '4201');

  return {
    root: import.meta.dirname,
    envDir: monorepoRoot,
    cacheDir: '../../node_modules/.vite/apps/web',
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, 'src'),
      },
    },
    plugins: [react(), nxViteTsPaths()],
    server: {
      port: webPort,
      // Toda a rede, não só o PC: o painel é aberto também do notebook.
      host: true,
      proxy: {
        '/api': {
          target: `http://127.0.0.1:${apiPort}`,
          changeOrigin: true,
        },
      },
    },
    preview: {
      port: webPort,
      host: 'localhost',
    },
    build: {
      outDir: '../../dist/apps/web',
      emptyOutDir: true,
      reportCompressedSize: true,
      target: ['chrome100', 'firefox100', 'safari16'],
    },
    test: {
      name: '@b2b/web',
      watch: false,
      globals: true,
      environment: 'jsdom',
      include: ['src/**/*.{test,spec}.{ts,tsx}'],
      reporters: ['default'],
    },
  };
});

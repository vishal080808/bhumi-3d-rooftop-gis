import path from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { handleTariffHttpRequest } from '../backend/tariffService.mjs';

function tariffBackendPlugin(): Plugin {
  let serverEnv: Record<string, string> = {};

  return {
    name: 'bhumi-tariff-api',
    configResolved(config) {
      serverEnv = loadEnv(config.mode, path.resolve(config.root, '../env'), '');
    },
    configureServer(server) {
      server.middlewares.use('/api/tariff', (req, res) => {
        void handleTariffHttpRequest(req, res, serverEnv);
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/tariff', (req, res) => {
        void handleTariffHttpRequest(req, res, serverEnv);
      });
    },
  };
}

export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/',
  envDir: process.env.VITE_SKIP_ENV === '1' ? false : '../env',
  plugins: [react(), tailwindcss(), tariffBackendPlugin()],
  server: {
    port: 5173,
    host: true,
  },
  optimizeDeps: {
    exclude: ['maplibre-gl'],
  },
});

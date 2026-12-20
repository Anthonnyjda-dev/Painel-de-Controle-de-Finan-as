import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { createFinanceApi } from './server/api.mjs';

export default defineConfig(({ mode }) => ({
  base: loadEnv(mode, '.', '').VERCEL === '1' ? '/' : '/Painel-de-Controle-de-Finan-as/',
  plugins: [
    {
      name: 'finance-local-api',
      configureServer(server) {
        server.middlewares.use(createFinanceApi(loadEnv(mode, server.config.root, '')));
      },
    },
    react(),
    tailwindcss(),
  ],
}));

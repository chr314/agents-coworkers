import preact from '@preact/preset-vite';
import { defaultClientConditions, defineConfig } from 'vite';
import { handbook } from './handbook.ts';

const server = process.env.ACW_SERVER ?? 'http://localhost:3000';

export default defineConfig({
  plugins: [preact(), handbook()],
  // The core's TypeScript, so the pages need no build of it first.
  resolve: { conditions: ['source', ...defaultClientConditions] },
  build: {
    target: 'es2023',
    chunkSizeWarningLimit: 1500,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': { target: server, ws: true },
      '/packs': server,
    },
  },
});

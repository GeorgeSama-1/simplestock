import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, 'client');
// Keep local installs at / and let a reverse proxy mount the app under a subdirectory.
const base = process.env.STOCK_BASE || '/';
if (!/^\/(?:[\w-]+\/)*$/.test(base)) throw new Error('STOCK_BASE must be a path like /stock/');

export default defineConfig({
  base,
  root: clientRoot,
  publicDir: path.resolve(clientRoot, 'public'),
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png'],
      manifest: {
        id: base,
        name: '极简进销存 · SimpleStock',
        lang: 'zh-CN',
        short_name: '极简进销存',
        description: '极简 PC 端轻进销存系统，支持免扫码拼音录单、移动加权成本与防窥模式。',
        theme_color: '#D9463B',
        background_color: '#F7F8FA',
        display: 'standalone',
        start_url: base,
        scope: base,
        icons: [
          {
            src: base + 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: base + 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: base + 'pwa-maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
        navigateFallback: base + 'index.html',
        navigateFallbackDenylist: [new RegExp('^' + base + 'api(?:[/?]|$)')],
        runtimeCaching: [
          {
            urlPattern: new RegExp('^https?://[^/]+' + base + 'api/'),
            handler: 'NetworkOnly',
          },
        ],
      },
      devOptions: {
        enabled: true,
        type: 'module',
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(clientRoot, 'src'),
    },
  },
  build: {
    outDir: path.resolve(clientRoot, 'dist'),
    emptyOutDir: true,
  },
  server: {
    hmr: process.env.DISABLE_HMR !== 'true',
    watch: process.env.DISABLE_HMR === 'true' ? null : {},
  },
});

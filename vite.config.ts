import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// BASE_PATH permite publicar em subpasta (ex.: GitHub Pages: /revisemais/)
// Versão exibida no app: commit publicado pela Vercel (ou "dev") + data do build.
const versao = (process.env.VERCEL_GIT_COMMIT_SHA ?? 'dev').slice(0, 7);
const dataBuild = new Date().toISOString().slice(0, 16).replace('T', ' ');

// Vade Mecum do Tô Advogando: no PC de desenvolvimento, /vade-mecum/* vai para a página dele (npm run dev lá, porta 5331).
const vadeDev = process.env.VITE_VADE_DEV || 'http://localhost:5331';

export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  define: {
    __VERSAO__: JSON.stringify(versao),
    __DATA_BUILD__: JSON.stringify(dataBuild),
  },
  server: {
    proxy: {
      '/vade-mecum': { target: vadeDev, changeOrigin: true, rewrite: (caminho) => caminho.replace(/^\/vade-mecum/, '') },
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      // O registro é feito em src/main.tsx (recarrega o app sozinho quando sai versão nova).
      injectRegister: false,
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'EstudeMais — Estudos para Concursos',
        short_name: 'EstudeMais',
        description: 'Organize matérias, revisões espaçadas e editais verticalizados.',
        lang: 'pt-BR',
        theme_color: '#1f3a5f',
        background_color: '#f6f7fb',
        display: 'standalone',
        start_url: '.',
        // Android (Chrome, app instalado): o EstudeMais aparece no menu Compartilhar. A questão chega em
        // /?compartilhar=1&text=... e o app abre o formulário com ela (src/main.tsx).
        share_target: {
          action: '/?compartilhar=1',
          method: 'GET',
          params: { title: 'title', text: 'text', url: 'url' },
        },
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
      workbox: {
        // inclui o worker do pdf.js (.mjs) no cache do app instalado
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,webmanifest}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        // /vade-mecum/* é do Tô Advogando (repassado pela Vercel): o service worker daqui não serve o index.html do app nessas
        // navegações nem guarda nada delas (não há runtimeCaching; o Vade tem o próprio service worker e o próprio cache).
        navigateFallbackDenylist: [/\/vade-mecum\//],
        // Avisos do Mentor no celular (toque do servidor de avisos do Advogando): public/sw-avisos.js.
        importScripts: ['sw-avisos.js'],
      },
    }),
  ],
});

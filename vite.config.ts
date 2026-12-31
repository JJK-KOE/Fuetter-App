import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig(({ mode }) => ({
  base: './', // läuft unter jeder Adresse, auch github.io/<Repository>/
  build: mode === 'demo' ? { outDir: 'demo', assetsInlineLimit: 10_000_000 } : { outDir: 'dist' },
  publicDir: mode === 'demo' ? false : 'public',
  plugins: [
    react(),
    mode === 'demo'
      ? viteSingleFile()
      : VitePWA({
          registerType: 'autoUpdate',
          injectRegister: 'script',
          includeAssets: ['apple-touch-icon.png'],
          workbox: {
            importScripts: ['push-sw.js'],
            globIgnores: ['push-sw.js'],
            globPatterns: ['**/*.{js,css,html,png,woff2}'],
          },
          manifest: {
            name: 'Futtertonnen', short_name: 'Futtertonnen', lang: 'de',
            description: 'Futtertonnen im Revier gemeinsam verwalten',
            start_url: './', scope: './', display: 'standalone', orientation: 'portrait',
            background_color: '#ffffff', theme_color: '#123f7a',
            icons: [
              { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
              { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
              { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
            ],
          },
        }),
  ],
}));

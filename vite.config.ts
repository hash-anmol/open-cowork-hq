import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Cowork HQ',
        short_name: 'Cowork HQ',
        description: 'Shared office for deep work: live blocks, presence, whiteboards, goals.',
        theme_color: '#4c78ee',
        background_color: '#f6f2ea',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        navigateFallbackDenylist: [/^\/auth/, /^\/api\//],
        // Precache the app shell; the heavy whiteboard chunks cache on first use.
        globPatterns: ['index.html', 'assets/index-*.{js,css}', '*.{svg,png}'],
        runtimeCaching: [
          { urlPattern: ({ url }) => url.pathname.startsWith('/assets/'), handler: 'CacheFirst', options: { cacheName: 'assets', expiration: { maxEntries: 200 } } },
          { urlPattern: ({ url }) => url.origin.includes('fonts.g'), handler: 'StaleWhileRevalidate', options: { cacheName: 'fonts' } },
        ],
      },
    }),
  ],
  build: { chunkSizeWarningLimit: 4000 },
})

import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { contentSecurityPolicy, precacheOnlyNeededFonts, woff2Only } from './scripts/build-plugins.ts';

const ROOT = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    woff2Only(),
    contentSecurityPolicy(loadEnv(mode, ROOT)),
    VitePWA({
      // 開発サーバーと 動作テスト（mode が e2e など）では Service Worker を 作らない
      disable: mode !== 'production',
      // 新しい版を いつ 使いはじめるかは src/pwa.ts が 決める（勝手に 読みなおさない）
      registerType: 'prompt',
      injectRegister: false,
      // public/manifest.webmanifest を そのまま 使う
      manifest: false,
      workbox: {
        // 先に 貯めるもの。サーバー（Supabase）との やりとりは ここにも 下にも 入れないので、貯まらない
        globPatterns: ['**/*.{html,js,css,svg,png,webmanifest,woff2}'],
        manifestTransforms: [precacheOnlyNeededFonts(ROOT)],
        // 画面は URL の # で 切りかえるので、ほかの URL を index.html に 置きかえる 必要はない
        navigateFallback: null,
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        runtimeCaching: [
          {
            // 先に 貯めなかった フォントの 小分け（自分の場所の .woff2 だけ）
            urlPattern: ({ sameOrigin, url }) => sameOrigin && url.pathname.endsWith('.woff2'),
            handler: 'CacheFirst',
            options: { cacheName: 'hoho-fonts', expiration: { maxEntries: 200 } },
          },
        ],
      },
    }),
  ],
  // 公開先が https://<名前>.github.io/<リポジトリ名>/ のように 途中のフォルダの下でも 動くように、相対のパスで 書き出す
  base: './',
  build: {
    // 小さい フォントを CSS に うめこまない（CSP の font-src を 自分の場所だけに するため）
    assetsInlineLimit: (file: string) => (file.endsWith('.woff2') ? false : undefined),
  },
}));

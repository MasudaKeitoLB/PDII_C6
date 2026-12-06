import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // 公開先が https://<名前>.github.io/<リポジトリ名>/ のように 途中のフォルダの下でも 動くように、相対のパスで 書き出す
  base: './',
});

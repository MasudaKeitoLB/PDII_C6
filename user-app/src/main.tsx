import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { AppStateProvider } from './flow/AppState';
import { serverConfig } from './lib/serverConfig';
import { ensureSampleData } from './lib/store';
import { startSync } from './lib/sync';
import { registerServiceWorker } from './pwa';
import './styles/fonts';
import './styles/global.css';

// サンプルの利用者（管理者画面の12人）を 今日の日付で用意する
ensureSampleData(new Date());

// 読み上げの声と 日本語の改行のために 言語を日本語にする（デモURLの外枠には lang がつかないため）
document.documentElement.lang = 'ja';

// iPhone の Safari は、タッチの受け手がないと :active（押したとき沈む表示・N-07）を出さない
document.addEventListener('touchstart', () => {}, { passive: true });

const root = document.getElementById('root')!;

// 公開用のビルドだけ、通信できない所でも 開けるように アプリを 端末に 貯める（開発・動作テスト・デモでは 使わない）
if (import.meta.env.PROD && import.meta.env.MODE === 'production') registerServiceWorker();

if (serverConfig.status === 'invalid') {
  // 接続の値が まちがっているときは、記録が サーバーに 届かないまま 使われてしまわないよう アプリを ひらかない
  console.error(`サーバーの接続の設定が まちがっています（${serverConfig.reason}）`);
  root.textContent = '接続の設定が まちがっています。作った人に 知らせてください。';
  root.style.cssText = 'padding:48px 24px;font-size:20px;line-height:1.8;color:#1b2a4a;';
} else {
  createRoot(root).render(
    <StrictMode>
      <AppStateProvider>
        <App />
      </AppStateProvider>
    </StrictMode>,
  );
  // サーバーに つながる設定のときだけ、まだ送っていない記録を 送りはじめる
  startSync();
}

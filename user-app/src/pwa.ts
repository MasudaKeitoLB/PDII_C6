// Service Worker（通信できない所でも 開けるように アプリを 端末に 貯める係）の 登録と、新しい版への 切りかえ（M-08）。
// 新しい版が 届いても すぐには 読みなおさない。歩いている最中や 入力の途中で 読みなおすと 中身が 消えるため。
// 切りかえてよい ときの 決まりは lib/swUpdate.ts。
import { AWAY_MS, canApplyUpdate } from './lib/swUpdate.ts';

export function registerServiceWorker(): void {
  // http（localhost 以外）や 古いブラウザには ない
  if (!('serviceWorker' in navigator)) return;
  const container = navigator.serviceWorker;

  let registration: ServiceWorkerRegistration | null = null;
  let touched = false;
  let freshAt = Date.now();
  let hiddenAt: number | null = null;
  /** この画面から 切りかえを たのんだ（ほかの タブが たのんだときは 読みなおさない） */
  let applying = false;

  const markTouched = () => {
    touched = true;
  };
  for (const type of ['pointerdown', 'keydown', 'input']) window.addEventListener(type, markTouched, { capture: true, passive: true });

  const applyIfSafe = () => {
    const waiting = registration?.waiting;
    // はじめて入れたとき（まだ 前の版が ない）は 切りかえる ものがない
    if (!waiting || !container.controller) return;
    // 歩きスマホ防止の間は うしろの画面に inert が つく（App.tsx）
    const locked = document.querySelector('[inert]') !== null;
    if (!canApplyUpdate({ hash: window.location.hash, touched, locked, freshForMs: Date.now() - freshAt })) return;
    applying = true;
    waiting.postMessage({ type: 'SKIP_WAITING' });
  };

  container.addEventListener('controllerchange', () => {
    if (!applying) return;
    applying = false;
    window.location.reload();
  });

  const watch = (worker: ServiceWorker | null) => {
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed') applyIfSafe();
    });
  };

  const checkForUpdate = () => {
    // 通信できないときは 何もしない
    void registration?.update().catch(() => {});
  };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      return;
    }
    if (hiddenAt !== null && Date.now() - hiddenAt >= AWAY_MS) {
      touched = false;
      freshAt = Date.now();
      // もどったときに 画面が 切りかわる（歩いた成果を 出す など）のを 待ってから 見る
      window.setTimeout(applyIfSafe, 1000);
    }
    hiddenAt = null;
    checkForUpdate();
  });

  const register = () => {
    // 相対の場所なので、公開先が 下のフォルダ（/hoho-play/）でも その中だけを 受けもつ
    container
      .register('./sw.js', { scope: './' })
      .then((r) => {
        registration = r;
        r.addEventListener('updatefound', () => watch(r.installing));
        watch(r.installing);
        // 前に 開いたときに 届いて 待っている版が あれば、ここで 切りかえる
        applyIfSafe();
      })
      .catch((e: unknown) => {
        // 貯められなくても アプリは そのまま 使える
        console.warn('アプリを 端末に 貯められませんでした', e);
      });
  };
  // 画面を 出すのを 先に するため、読みこみが おわってから 登録する
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}

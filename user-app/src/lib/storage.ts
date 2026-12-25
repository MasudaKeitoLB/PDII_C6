// 端末への保存。プライベートモードなどで使えないときは メモリに置いて 動き続ける。
//
// いつも localStorage を 正とする。ほかのタブが 書いた 新しい値を、このページの 古い値で 隠さない（監査 H-03）。
// 書けなかった値だけを メモリに 持ち、つぎに 書けるか、ほかのタブが 同じ所に 書くまで それを 使う。

/** localStorage に 書けなかった値。null は「このページで消した」しるし */
const unsaved = new Map<string, string | null>();

let failed = false;
const failedListeners = new Set<() => void>();

function setFailed(next: boolean): void {
  // 画面の ない所（node のテスト）では、もともと 保存する 場所が ない だけなので 失敗とは みない
  if (typeof window === 'undefined' || failed === next) return;
  failed = next;
  failedListeners.forEach((l) => l());
}

/** この端末に 保存できていないか（いっぱい・保存を 止めている 設定 など。監査 L-05） */
export function getStorageError(): boolean {
  return failed;
}

export function subscribeStorageError(listener: () => void): () => void {
  failedListeners.add(listener);
  return () => failedListeners.delete(listener);
}

if (typeof window !== 'undefined') {
  // ほかのタブが 書けたなら、書けずに 持っていた 値より そちらが 新しい
  window.addEventListener('storage', (e) => {
    if (e.key === null) unsaved.clear();
    else unsaved.delete(e.key);
  });
}

export function readText(key: string): string | null {
  if (unsaved.has(key)) return unsaved.get(key) ?? null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeText(key: string, text: string): void {
  try {
    window.localStorage.setItem(key, text);
    // 例外を 出さずに 捨てる ブラウザも あるので、書けたかを 読んで 確かめる
    if (window.localStorage.getItem(key) !== text) throw new Error('not saved');
    unsaved.delete(key);
    setFailed(false);
  } catch {
    // 保存できない環境でも 画面は そのまま使える
    unsaved.set(key, text);
    setFailed(true);
  }
}

export function removeKey(key: string): void {
  try {
    window.localStorage.removeItem(key);
    unsaved.delete(key);
  } catch {
    unsaved.set(key, null);
  }
}

/** こわれた JSON は fallback にする */
export function parseJson<T>(text: string | null, fallback: T): T {
  if (text === null) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

export function readJson<T>(key: string, fallback: T): T {
  return parseJson(readText(key), fallback);
}

export function writeJson(key: string, value: unknown): void {
  writeText(key, JSON.stringify(value));
}

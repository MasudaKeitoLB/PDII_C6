// この端末で さいごに 使った 文字の大きさ（M-02）。ログインしていない 画面（はじめの画面・登録・ログイン）でも 同じ大きさで 出す。

import { readJson, writeJson } from './storage.ts';
import type { TextSize } from './types.ts';

const KEY = 'hoho.lastTextSize';

export function getLastTextSize(): TextSize {
  const saved = readJson<unknown>(KEY, null);
  return saved === 'large' || saved === 'xlarge' ? saved : 'normal';
}

export function setLastTextSize(size: TextSize): void {
  if (getLastTextSize() !== size) writeJson(KEY, size);
}

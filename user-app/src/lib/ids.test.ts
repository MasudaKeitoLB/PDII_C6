// 端末・利用者の ID と 合言葉の テスト（npm test）

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newToken, newUuid } from './ids.ts';

test('newUuid：UUID v4 の形で、毎回 ちがう', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 200; i += 1) {
    const id = newUuid();
    assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    seen.add(id);
  }
  assert.equal(seen.size, 200);
});

test('newUuid：crypto.randomUUID が 使えない環境でも 作れる', () => {
  const c = globalThis.crypto;
  const original = c.randomUUID;
  // http の LAN で開いたときのように randomUUID だけ 無い状態にする
  Object.defineProperty(c, 'randomUUID', { value: undefined, configurable: true });
  try {
    assert.match(newUuid(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  } finally {
    Object.defineProperty(c, 'randomUUID', { value: original, configurable: true });
  }
});

test('newToken：43文字の base64url（サーバーが 受けつける 32〜128文字）で、毎回 ちがう', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 200; i += 1) {
    const t = newToken();
    assert.match(t, /^[A-Za-z0-9_-]{43}$/);
    seen.add(t);
  }
  assert.equal(seen.size, 200);
});

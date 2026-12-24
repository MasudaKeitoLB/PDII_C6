// ログインの 合言葉の文字の くらべかたの テスト（npm test）
// store.ts の loginAppUser は react を 読むので、くらべる部分（sameLetter）だけを ためす

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sameLetter } from './loginMatch.ts';

test('sameLetter：文字を 決めた人は 同じ文字のときだけ 合う', () => {
  assert.equal(sameLetter('H', 'H'), true);
  assert.equal(sameLetter('H', 'A'), false);
});

test('sameLetter：文字を 決めた人に 文字なしでは 入れない（C-01）', () => {
  assert.equal(sameLetter('H', null), false);
  assert.equal(sameLetter('H', undefined), false);
});

test('sameLetter：文字を 決めていない人は 名前と誕生日だけで 入る（画面で 選んだ文字は 見ない）', () => {
  assert.equal(sameLetter(null, null), true);
  assert.equal(sameLetter(null, 'A'), true);
  // 古い保存で 文字の欄が ない人も「決めていない」と おなじ
  assert.equal(sameLetter(undefined, 'A'), true);
});

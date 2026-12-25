import assert from 'node:assert/strict';
import { test } from 'node:test';
import { codeCheck, codeFrom, codeGroups, codeOk, DAMM, CODE_LENGTH } from './socialRules.ts';

const samples = Array.from({ length: 200 }, (_, i) => String((i * 48_271 + 7) % 100_000_000).padStart(8, '0'));

test('番号の 計算の 表は、どの行・列にも 同じ数が なく、対角は すべて 0', () => {
  assert.equal(DAMM.length, 100);
  for (let i = 0; i < 10; i++) {
    assert.equal(new Set(DAMM.slice(i * 10, i * 10 + 10)).size, 10);
    assert.equal(new Set(Array.from({ length: 10 }, (_, j) => DAMM[j * 10 + i])).size, 10);
    assert.equal(DAMM[i * 11], '0');
  }
});

test('作った番号は 正しい番号に なり、もう一方の 種類としては いつも まちがい', () => {
  for (const s of samples) {
    const friend = codeFrom(s, 'friend');
    const club = codeFrom(s, 'club');
    assert.equal(friend.length, CODE_LENGTH);
    assert.ok(codeOk(friend, 'friend') && codeOk(club, 'club'));
    assert.ok(!codeOk(friend, 'club') && !codeOk(club, 'friend'));
  }
});

test('1けたの 打ちまちがいと、となりどうしの 入れかわりは すべて 見つかる', () => {
  for (const s of samples) {
    const code = codeFrom(s, 'friend');
    for (let i = 0; i < code.length; i++) {
      for (let d = 0; d < 10; d++) {
        if (String(d) === code[i]) continue;
        assert.ok(!codeOk(code.slice(0, i) + d + code.slice(i + 1), 'friend'));
      }
      if (i + 1 < code.length && code[i] !== code[i + 1]) {
        assert.ok(!codeOk(code.slice(0, i) + code[i + 1] + code[i] + code.slice(i + 2), 'friend'));
      }
    }
  }
});

test('けた数が ちがうもの・数字でないものは 番号ではない', () => {
  for (const bad of ['', '12345678', '1234567890', '12345678a', '１２３４５６７８９', ' 23456789']) assert.ok(!codeOk(bad, 'friend'));
  assert.equal(codeCheck('', 'friend'), 0);
});

test('番号は 3けたずつに 分ける（打っている とちゅうも）', () => {
  assert.deepEqual(codeGroups('123456789'), ['123', '456', '789']);
  assert.deepEqual(codeGroups('1234'), ['123', '4']);
  assert.deepEqual(codeGroups(''), []);
});

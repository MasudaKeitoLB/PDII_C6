// 名前の くらべかたの テスト（npm test）

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchesName, normalizeName } from './names.ts';

const person = (name: string, kana: string | null = null, nickname = 'さくら') => ({ name, kana, nickname });

const finds = (user: ReturnType<typeof person>, ...queries: string[]) => {
  for (const q of queries) assert.equal(matchesName(user, q), true, `「${q}」で ${user.name} さんが 見つからない`);
};
const misses = (user: ReturnType<typeof person>, ...queries: string[]) => {
  for (const q of queries) assert.equal(matchesName(user, q), false, `「${q}」で ${user.name} さんが 見つかってしまう`);
};

test('normalizeName：空白と 全角・半角だけ そろえる。カタカナと ひらがなは 別のまま（ログインの くらべかたは かえない）', () => {
  assert.equal(normalizeName(' 山田　花子 '), '山田花子');
  assert.equal(normalizeName('ﾔﾏﾀﾞ'), 'ヤマダ');
  assert.notEqual(normalizeName('ヤマダ'), normalizeName('やまだ'));
});

test('matchesName：何も入れていない・空白だけなら 全員', () => {
  finds(person('山田 花子'), '', ' ', '　');
});

test('matchesName：漢字の名前は 空白が あっても なくても 見つかる', () => {
  finds(person('山田 花子'), '山田', '花子', '山田花子', '山田 花子', '山田　花子');
});

test('matchesName：カタカナの名前は 全角・半角・ひらがなの どれでも 見つかる', () => {
  finds(person('ヤマダ ハナコ'), 'ヤマダ', 'やまだ', 'ﾔﾏﾀﾞ', 'ヤマダ　ハナコ', 'はなこ');
  finds(person('タカハシ マリア'), 'マリア', 'まりあ', 'ﾏﾘｱ');
});

test('matchesName：ヴ・ヶ の入る名前も 見つかる', () => {
  finds(person('ヴァイオレット'), 'ヴァイ', 'ゔぁい', 'ｳﾞｧｲ');
  finds(person('一ヶ瀬 正'), '一ヶ瀬', '一ゖ瀬');
});

test('matchesName：よみがなが あれば ひらがなでも カタカナでも 見つかる', () => {
  finds(person('佐々木 一郎', 'ささき いちろう'), 'ささき', 'ササキ', 'ｻｻｷ', 'ささきいちろう');
});

test('matchesName：よみがなが 無い人は 呼び名で 見つかる', () => {
  finds(person('山田 花子', null, 'はなこ'), 'はなこ', 'ハナコ', 'ﾊﾅｺ');
});

test('matchesName：ちがう名前は 見つからない', () => {
  misses(person('山田 花子', 'やまだ はなこ', 'はなちゃん'), '田中', 'たなか', 'タナカ', '山田太郎');
  misses(person('山田 花子'), 'やまだ');
});

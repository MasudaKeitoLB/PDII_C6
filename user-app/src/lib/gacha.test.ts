// ガチャの テスト（npm test）

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ItemDef } from '../data/items.ts';
import {
  GACHA_COST,
  GACHA_ITEMS,
  GACHA_PITY,
  GACHA_RATES,
  GACHA_REFUND,
  gachaOdds,
  gachaResult,
  pickItem,
  pullGacha,
  pullsSinceRare,
  ratePercent,
  rateWords,
  type Rarity,
} from './gacha.ts';
import { itemCounts, newPlay, type PlayState } from './play.ts';
import { mulberry32 } from './random.ts';

const RARITIES: Rarity[] = [1, 2, 3];
const item = (id: string, rarity: Rarity): ItemDef => ({ id, name: id, slot: 'charm', rarity, note: '', from: ['gacha'] });
const at = (i: number) => new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString();
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
const near = (a: number, b: number, d: number, msg: string) => assert.ok(Math.abs(a - b) < d, `${msg}：${a} と ${b}`);

test('確率の 合計は 1（かならず 出る 回・ものが 無い 出やすさが あるときも）', () => {
  near(sum(RARITIES.map((r) => GACHA_RATES[r])), 1, 1e-9, '決めた 表');
  for (let since = 0; since <= GACHA_PITY + 1; since += 1) near(sum(gachaOdds(since).map((o) => o.rate)), 1, 1e-9, `${since}回`);
  for (const items of [[item('a', 1)], [item('a', 1), item('c', 3)], [item('b', 2), item('c', 3)]]) {
    for (const since of [0, GACHA_PITY]) near(sum(gachaOdds(since, items).map((o) => o.rate)), 1, 1e-9, '足りない 表');
  }
});

test('どの 出やすさにも ものが あり、画面の ことばと 数が 決めた 確率と 合う', () => {
  assert.deepEqual(gachaOdds().map((o) => o.rarity), RARITIES);
  assert.deepEqual(gachaOdds().map((o) => [rateWords(o.rate), ratePercent(o.rate)]), [
    ['10回に 7回くらい', '70%'],
    ['10回に 2回くらい', '20%'],
    ['10回に 1回くらい', '10%'],
  ]);
  assert.equal(rateWords(0.04), '25回に 1回くらい');
  assert.equal(rateWords(1), 'かならず');
});

test('10万回 引いた 割合が、画面に 出した 確率と 合う（かならず 出る 回も その回の 表示の とおり）', () => {
  const rand = mulberry32(7);
  const N = 100_000;
  const got: Record<Rarity, number> = { 1: 0, 2: 0, 3: 0 };
  const shown: Record<Rarity, number> = { 1: 0, 2: 0, 3: 0 };
  const plain: Record<Rarity, number> = { 1: 0, 2: 0, 3: 0 };
  const items: Record<string, number> = {};
  let since = 0;
  let longest = 0;
  for (let i = 0; i < N; i += 1) {
    const odds = gachaOdds(since);
    for (const o of odds) shown[o.rarity] += o.rate;
    const { rarity, id } = pickItem(odds, rand);
    got[rarity] += 1;
    if (since < GACHA_PITY - 1) plain[rarity] += 1;
    items[id] = (items[id] ?? 0) + 1;
    since = rarity === 3 ? 0 : since + 1;
    longest = Math.max(longest, since);
  }
  const plainAll = sum(RARITIES.map((r) => plain[r]));
  for (const r of RARITIES) {
    near(got[r] / N, shown[r] / N, 0.005, `出やすさ${r} 表示の 合計`);
    near(plain[r] / plainAll, GACHA_RATES[r], 0.005, `出やすさ${r} ふつうの 回`);
    // 同じ 出やすさの 中では どれも 同じくらい
    const same = GACHA_ITEMS.filter((i) => i.rarity === r);
    for (const i of same) near(items[i.id] / got[r], 1 / same.length, 0.02, i.id);
  }
  assert.equal(longest, GACHA_PITY - 1, 'めずらしいものが 出ない 続きは 決めた 回数より 短い');
});

test('引く：めずらしいものは 決まった回数までに かならず 出る（いちばん 運が 悪くても）', () => {
  let play = newPlay();
  for (let i = 0; i < GACHA_PITY * 3; i += 1) {
    assert.equal(pullsSinceRare(play), i % GACHA_PITY);
    // いつも よく 出るものを 引く 乱数
    play = pullGacha(play, 1e6, { pullId: `${i}`, at: at(i) }, () => 0);
    assert.equal(gachaResult(play, `${i}`)?.item.rarity === 3, i % GACHA_PITY === GACHA_PITY - 1, `${i + 1}回目`);
  }
});

test('引く：ポイントが へり、ものが 1つ ふえる。同じものなら ポイントが もどる', () => {
  const balance = (p: PlayState) => 100 + sum(p.points.map((e) => e.points));
  const first = pullGacha(newPlay(), 100, { pullId: 'a', at: at(0) }, () => 0);
  assert.equal(balance(first), 100 - GACHA_COST);
  assert.equal(gachaResult(first, 'a')?.refund, 0);
  const second = pullGacha(first, 100, { pullId: 'b', at: at(1) }, () => 0);
  assert.equal(balance(second), 100 - GACHA_COST * 2 + GACHA_REFUND);
  assert.equal(gachaResult(second, 'b')?.refund, GACHA_REFUND);
  assert.deepEqual(Object.values(itemCounts(second)), [2]);
});

test('引く：同じ しるしの 二度押し・足りないとき・ものが 無いときは 何も 変えない', () => {
  const once = pullGacha(newPlay(), 100, { pullId: 'a', at: at(0) }, () => 0);
  assert.equal(pullGacha(once, 100, { pullId: 'a', at: at(1) }, () => 0.9), once);
  const poor = newPlay();
  assert.equal(pullGacha(poor, GACHA_COST - 1, { pullId: 'a', at: at(0) }, () => 0), poor);
  assert.equal(pullGacha(poor, 100, { pullId: 'a', at: at(0) }, () => 0, []), poor);
  assert.equal(gachaResult(poor, 'a'), null);
});

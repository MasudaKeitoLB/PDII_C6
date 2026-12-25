// 遊びの記録（ポイント・持ちもの・着がえ・スタンプ）の テスト（npm test）

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newGame } from './game.ts';
import {
  UNKNOWN_AT,
  addBonus,
  addGains,
  isDayKey,
  itemCounts,
  mergePlay,
  newPlay,
  normalizePlay,
  playOf,
  pointBalance,
  spendPoints,
  wear,
  type PlayState,
} from './play.ts';
import { mulberry32 } from './random.ts';

const AT = '2026-12-25T01:00:00.000Z';
const user = (play: PlayState | undefined, points: number) => ({ play, game: { ...newGame(1), points } });
const use = (id: string, cost: number) => ({ id, at: AT, kind: 'gacha' as const, cost, ref: 'x' });

// ---------- ポイントを 使う ----------

test('spendPoints：足りるときだけ 使える（ちょうどは 使える、1 足りないと 何も 変えない）', () => {
  const after = spendPoints(newPlay(), 30, use('a', 30));
  assert.ok(after);
  assert.equal(pointBalance(user(after, 30)), 0);
  assert.equal(spendPoints(newPlay(), 29, use('a', 30)), null);
  assert.equal(spendPoints(after, 30, use('b', 1)), null, '使いきった あとは 使えない');
});

test('spendPoints：同じ id では 2回 使わない（二度押し）。おかしな 数も 断る', () => {
  const once = spendPoints(newPlay(), 100, use('a', 30))!;
  assert.equal(spendPoints(once, 100, use('a', 30)), null);
  assert.equal(pointBalance(user(once, 100)), 70);
  for (const cost of [-1, 1.5, Number.NaN, Infinity]) assert.equal(spendPoints(newPlay(), 100, use('b', cost)), null, `${cost}`);
});

test('spendPoints：でたらめな 順で 使っても もらっても、残りは 0 より 下に ならず、足し算と 合う', () => {
  for (let seed = 0; seed < 50; seed += 1) {
    const rand = mulberry32(seed);
    const earned = Math.floor(rand() * 300);
    let play = newPlay();
    let left = earned;
    for (let i = 0; i < 60; i += 1) {
      const n = Math.floor(rand() * 60);
      if (rand() < 0.3) {
        play = addBonus(play, { id: `b${i}`, at: AT, points: n, ref: '' });
        left += n;
        continue;
      }
      const next = spendPoints(play, earned, use(`u${i}`, n));
      assert.equal(next !== null, n <= left, `種${seed} ${i}回目：残り ${left} で ${n}`);
      if (next) {
        play = next;
        left -= n;
      }
      assert.equal(pointBalance(user(play, earned)), left);
    }
  }
});

test('pointBalance：2つの端末で 同時に 使って 足りなくなっても 0。前の版の 記録（play なし）は 全部 使える', () => {
  const a = spendPoints(newPlay(), 40, use('a', 30))!;
  const b = spendPoints(newPlay(), 40, use('b', 30))!;
  assert.equal(pointBalance(user(mergePlay(a, b), 40)), 0);
  assert.equal(pointBalance(user(undefined, 1280)), 1280);
});

test('addBonus・addGains：同じ id では 1回だけ。itemCounts は ものごとの 数', () => {
  const bonus = { id: 'quest:x', at: AT, points: 50, ref: 'x' };
  assert.equal(pointBalance(user(addBonus(addBonus(newPlay(), bonus), bonus), 0)), 50);
  const gain = (id: string, item: string) => ({ id, item, at: AT, from: 'drop' as const });
  const play = addGains(addGains(newPlay(), [gain('drop:1:1', 'a'), gain('drop:1:1', 'a'), gain('drop:1:2', 'b')]), [gain('drop:1:1', 'a'), gain('drop:1:9', 'a')]);
  assert.deepEqual(itemCounts(play), { a: 2, b: 1 });
});

test('wear：持っている ものだけ 着けられる。null で はじめの すがたに もどる', () => {
  const play = addGains(newPlay(), [{ id: 'g', item: 'hat-sakura', at: AT, from: 'gacha' }]);
  assert.equal(wear(play, 'cloth', 'cloth-kon', AT), play, '持っていない');
  const worn = wear(play, 'hat', 'hat-sakura', AT);
  assert.deepEqual(worn.look, { hat: 'hat-sakura', cloth: null, tool: null, changedAt: AT });
  assert.equal(wear(worn, 'hat', null, AT).look.hat, null);
});

// ---------- 2つの端末の 記録を 合わせる ----------

/** でたらめな 遊びの記録。id と 日時を せまい 範囲から えらんで、わざと ぶつける */
function randomPlay(rand: () => number): PlayState {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)];
  const at = () => new Date(Date.UTC(2026, 11, 1 + Math.floor(rand() * 4))).toISOString();
  const many = <T>(make: () => T) => Array.from({ length: Math.floor(rand() * 6) }, make);
  const marks = (keys: readonly string[]) => Object.fromEntries(many(() => [pick(keys), at()]));
  return normalizePlay({
    points: many(() => {
      const kind = pick(['gacha', 'coupon', 'bonus'] as const);
      return { id: `p${Math.floor(rand() * 5)}`, at: at(), kind, points: (kind === 'bonus' ? 1 : -1) * Math.floor(rand() * 3) * 10, ref: pick(['a', 'b']) };
    }),
    gains: many(() => ({ id: `g${Math.floor(rand() * 5)}`, at: at(), item: pick(['a', 'b']), from: pick(['drop', 'gacha']) })),
    look: { hat: pick([null, 'a', 'b']), cloth: null, tool: pick([null, 'c']), changedAt: pick([null, at(), at()]) },
    stamps: marks(['2026-12-01', '2026-12-02', '2026-12-03']),
    titles: marks(['constructor', 'b']),
    quests: marks(['a', 'b']),
    tutorialAt: pick([null, at()]),
    notices: { goal: rand() < 0.5, quest: rand() < 0.5, thanks: false, changedAt: pick([null, at()]) },
  });
}

test('mergePlay：順番を 入れかえても・まとめ方を かえても・くり返しても 同じ（でたらめな 記録 2,000組）', () => {
  const rand = mulberry32(20261225);
  for (let i = 0; i < 2000; i += 1) {
    const [a, b, c] = [randomPlay(rand), randomPlay(rand), randomPlay(rand)];
    const ab = mergePlay(a, b);
    assert.equal(JSON.stringify(ab), JSON.stringify(mergePlay(b, a)), `${i}：入れかえ`);
    assert.equal(JSON.stringify(mergePlay(ab, c)), JSON.stringify(mergePlay(a, mergePlay(b, c))), `${i}：まとめ方`);
    assert.equal(JSON.stringify(mergePlay(ab, b)), JSON.stringify(ab), `${i}：くり返し`);
    assert.equal(JSON.stringify(mergePlay(a, a)), JSON.stringify(a), `${i}：自分と`);
    // 合わせても 何も なくならない
    const ids = new Set(ab.gains.map((g) => g.id));
    for (const g of [...a.gains, ...b.gains]) assert.ok(ids.has(g.id));
    assert.equal(ids.size, ab.gains.length, '同じ id は 1つ');
  }
});

test('mergePlay：書き方の ちがう 同じ時刻・わからない日時でも、早い・わかる ほうを 残す', () => {
  const stamp = (at: string) => ({ ...newPlay(), stamps: { '2026-12-25': at } });
  const early = '2026-12-25T09:00:00+09:00'; // 0時（UTC）
  assert.equal(mergePlay(stamp(AT), stamp(early)).stamps['2026-12-25'], early);
  const title = (at: string) => ({ ...newPlay(), titles: { t: at } });
  assert.equal(mergePlay(title(UNKNOWN_AT), title(AT)).titles.t, AT);
  assert.equal(mergePlay(title(AT), title(UNKNOWN_AT)).titles.t, AT);
});

// ---------- 保存した記録を 直す ----------

test('normalizePlay：無い・形が ちがう ときは 空の 記録', () => {
  for (const raw of [undefined, null, 1, 'x', [], {}, { points: 'x', gains: {}, look: 3, stamps: [], notices: null }]) {
    assert.deepEqual(normalizePlay(raw), newPlay());
  }
  assert.deepEqual(playOf({}), newPlay());
});

test('normalizePlay：こわれた 所だけを 捨て、正しい 分は 残す', () => {
  const good = { id: 'gacha:1', at: AT, kind: 'gacha', points: -30, ref: 'hat-sakura' };
  const gain = { id: 'gacha:1', at: AT, item: 'hat-sakura', from: 'gacha' };
  const play = normalizePlay({
    v: 9,
    points: [good, good, null, { ...good, id: '' }, { ...good, id: 'x', points: 30 }, { ...good, id: 'y', points: Number.NaN }, { ...good, id: 'z', kind: '?' }, { ...good, id: 'b', kind: 'bonus', points: -5 }],
    gains: [gain, { ...gain, id: 'no-item', item: 3 }, { ...gain, id: 'from', from: 'shop' }, { ...gain, id: 'lost-date', at: 'きのう' }],
    look: { hat: 'hat-sakura', cloth: 5, changedAt: 'x' },
    stamps: { '2026-12-25': AT, '2026-02-30': AT, きのう: AT, '2026-12-24': null },
    titles: { first: 7 },
    quests: { spring: '2026-04-01T09:00:00+09:00' },
    tutorialAt: AT,
    notices: { goal: true, quest: 'yes' },
  });
  assert.deepEqual(play, {
    v: 1,
    points: [good],
    gains: [gain, { ...gain, id: 'lost-date', at: UNKNOWN_AT }],
    look: { hat: 'hat-sakura', cloth: null, tool: null, changedAt: null },
    stamps: { '2026-12-24': '2026-12-24T00:00:00.000Z', '2026-12-25': AT },
    titles: { first: UNKNOWN_AT },
    quests: { spring: '2026-04-01T00:00:00.000Z' },
    tutorialAt: AT,
    notices: { goal: true, quest: false, thanks: false, changedAt: null },
  });
  assert.deepEqual(normalizePlay(JSON.parse(JSON.stringify(play))), play, '2回 通しても 同じ');
});

test('isDayKey：本当に ある 日付だけ', () => {
  for (const ok of ['2026-12-25', '2028-02-29']) assert.ok(isDayKey(ok), ok);
  for (const no of ['2026-02-29', '2026-13-01', '2026-1-1', '', 'x']) assert.ok(!isDayKey(no), no);
});

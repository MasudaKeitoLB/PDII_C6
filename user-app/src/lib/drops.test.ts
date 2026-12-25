// 落としものの テスト（npm test）

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ItemDef } from '../data/items.ts';
import { DROP_RATE, defeatsUpTo, dropOf, dropsBetween } from './drops.ts';
import { AREA_STEPS, LAP_END, LAP_STEPS, STEPS_PER_ENEMY, clearPending, newGame, startLap, walk } from './game.ts';
import { addGains, mergePlay, newPlay, normalizePlay, type ItemGain } from './play.ts';
import { mulberry32 } from './random.ts';
import type { GameState } from './types.ts';

const AT = '2026-12-25T01:00:00.000Z';
/** どの道にも ふつう・めずらしい ものが ある 表 */
const TABLE: ItemDef[] = ([1, 2, 3, 4, 5, 6, 7] as const).flatMap((area) =>
  ([1, 2, 3] as const).map((rarity) => ({ id: `a${area}-${rarity}`, name: '', slot: 'charm' as const, rarity, note: '', from: ['drop' as const], area })),
);
const drops = (before: GameState, after: GameState, at = AT) => dropsBetween(before, after, at, TABLE);
const ids = (gains: ItemGain[]) => gains.map((g) => `${g.id}=${g.item}`);

/** まとめずに 少しずつ 歩いたときの 落としもの */
function walkBy(seed: number, total: number, next: () => number): ItemGain[] {
  const got: ItemGain[] = [];
  let game = newGame(seed);
  for (let left = total; left > 0; ) {
    const steps = Math.min(left, next());
    const after = walk(game, steps);
    got.push(...drops(game, after));
    // ときどき 成果を 見おわる
    game = next() % 3 === 0 ? clearPending(after) : after;
    left -= steps;
  }
  return got;
}

test('defeatsUpTo：walk が たおす 数と いつも 同じ（道中・ボス・年こしの峠）', () => {
  const rand = mulberry32(3);
  let game = newGame(9);
  while (game.pos < LAP_END + 20_000) {
    const after = walk(clearPending(game), 1 + Math.floor(rand() * 4000));
    assert.equal(defeatsUpTo(after.pos) - defeatsUpTo(game.pos), after.pending!.enemies.length, `${game.pos} → ${after.pos}`);
    game = after;
  }
  assert.equal(defeatsUpTo(0), 0);
  assert.equal(defeatsUpTo(AREA_STEPS), 161);
});

test('同じ所を 歩けば、まとめて 歩いても 分けて 歩いても 同じ 落としもの。id は 重ならない', () => {
  for (const seed of [1, 42, 2026]) {
    const rand = mulberry32(seed);
    const total = LAP_STEPS + 60_000;
    const once = drops(newGame(seed), walk(newGame(seed), total));
    assert.deepEqual(ids(walkBy(seed, total, () => 1 + Math.floor(rand() * 9000))), ids(once));
    assert.equal(new Set(once.map((g) => g.id)).size, once.length);
  }
});

test('2つの端末で 同じ所を 歩いても、合わせると 1つずつ（遠くまで 歩いた ほうと 同じ）', () => {
  const seed = 77;
  const play = (steps: number, at: string) => addGains(newPlay(), drops(newGame(seed), walk(newGame(seed), steps), at));
  const phone = play(50_000, AT);
  const tablet = play(80_000, '2026-12-26T01:00:00.000Z');
  assert.ok(phone.gains.length > 0);
  const merged = mergePlay(phone, tablet);
  assert.deepEqual([...merged.gains].map((g) => `${g.id}=${g.item}`).sort(), ids(tablet.gains).sort());
  assert.deepEqual(normalizePlay(merged), merged);
});

test('巡りが かわると id も 出るものも かわる', () => {
  const end = walk(newGame(5), LAP_END);
  const lap2 = startLap(clearPending(end));
  const gains = drops(lap2, walk(lap2, 100_000));
  assert.ok(gains.length > 0 && gains.every((g) => g.id.startsWith('drop:2:')));
  const items = (gs: ItemGain[]) => gs.map((g) => `${g.id.split(':')[2]}=${g.item}`).join();
  assert.notEqual(items(gains), items(drops(newGame(5), walk(newGame(5), 100_000))));
});

test('1日 5,000歩で 平均 1〜2個。ふつうの敵は 決めた 確率、レア・ボスは かならず 落とす', () => {
  const days = LAP_STEPS / 5000;
  let count = 0;
  const seeds = 40;
  for (let seed = 0; seed < seeds; seed += 1) count += drops(newGame(seed), walk(newGame(seed), LAP_STEPS)).length;
  const perDay = count / seeds / days;
  assert.ok(perDay > 1 && perDay < 2, `1日 ${perDay.toFixed(2)}個`);

  let normal = 0;
  const N = 20_000;
  for (let no = 1; no <= N; no += 1) if (dropOf(1, 1, no, 'amagumo', TABLE)) normal += 1;
  assert.ok(Math.abs(normal / N - DROP_RATE) < 0.01, `ふつう ${normal / N}`);
  for (let no = 1; no <= 200; no += 1) for (const id of ['donburako', 'hanafubuki', 'hatsuhinode'] as const) assert.ok(dropOf(1, 1, no, id, TABLE), id);
});

test('その敵の 道の ものを 落とす。道の 決まっていない ものは どこでも。落とす ものが 無ければ 何も 出ない', () => {
  for (let no = 1; no <= 300; no += 1) {
    const got = dropOf(8, 1, no, 'azegaeru', TABLE);
    if (got) assert.equal(got.area, 2);
    assert.equal(dropOf(8, 1, no, 'azegaeru', TABLE.filter((i) => i.area !== 2)), null);
  }
  const anywhere: ItemDef = { ...TABLE[0], id: 'any', area: undefined };
  assert.equal(dropOf(8, 1, 1, 'samidare', [anywhere])?.id, 'any');
  assert.equal(dropOf(8, 1, 1, 'samidare', [{ ...anywhere, from: ['gacha'] }]), null, 'ガチャの ものは 落とさない');
});

test('歩いても 敵に 会わなければ 何も 出ない', () => {
  const game = newGame(1);
  assert.deepEqual(drops(game, walk(game, STEPS_PER_ENEMY - 1)), []);
  assert.deepEqual(drops(game, walk(game, 0)), []);
});

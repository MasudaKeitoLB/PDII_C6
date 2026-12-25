import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AREAS } from '../data/areas.ts';
import { ENEMIES, type EnemyId } from '../data/enemies.ts';
import { newGame } from './game.ts';
import { newsOf, NO_NEWS } from './news.ts';
import { itemCounts, mergePlay, newPlay } from './play.ts';
import { needsTutorial, keepTutorial } from './tutorial.ts';
import { allCount, allRoadsReward, claimableZukan, claimZukan, pageCount, pageEnemies, rareCount, roadReward, ZUKAN_PAGES } from './zukan.ts';

const AT = new Date(2026, 11, 25, 10, 0);
const seenOf = (ids: readonly EnemyId[]) => Object.fromEntries(ids.map((id) => [id, 1])) as Partial<Record<EnemyId, number>>;
const road1 = AREAS[0].normals;
const roads98 = ENEMIES.filter((e) => e.area !== 'end').map((e) => e.id);

describe('図鑑', () => {
  it('ページを 合わせると 100体で、重ならない', () => {
    const all = ZUKAN_PAGES.flatMap((p) => pageEnemies(p).map((e) => e.id));
    assert.equal(all.length, 100);
    assert.equal(new Set(all).size, 100);
  });

  it('会った 数：同じ敵に 何回 会っても 1つ。レアは 7つの うち', () => {
    const seen = { amagumo: 13, donburako: 1 };
    assert.deepEqual(allCount(seen), { met: 2, total: 100 });
    assert.deepEqual(rareCount(seen), { met: 1, total: 7 });
    assert.deepEqual(pageCount(1, seen), { met: 2, total: 14 });
    assert.deepEqual(pageCount('end', seen), { met: 0, total: 2 });
  });

  it('道の ふつう 12体で かざり糸。レアと ボスは いらない', () => {
    const play = newPlay();
    assert.equal(roadReward(1, seenOf(road1.slice(1)), play)!.done, false);
    assert.equal(roadReward(1, seenOf(road1), play)!.done, true);
    assert.equal(roadReward('end', {}, play), null);
  });

  it('そろう前は 受け取れない。受け取りは 1回だけで、2つの 端末でも 1つ', () => {
    const play = newPlay();
    assert.equal(claimZukan(play, seenOf(road1.slice(1)), 'zukan:road-1', AT), play);
    const seen = seenOf(road1);
    const got = claimZukan(play, seen, 'zukan:road-1', AT);
    assert.deepEqual(itemCounts(got), { 'hat-sakura': 1 });
    assert.equal(claimZukan(got, seen, 'zukan:road-1', AT), got);
    assert.equal(mergePlay(got, claimZukan(newPlay(), seen, 'zukan:road-1', new Date(0))).gains.length, 1);
    assert.equal(claimableZukan(seen, got), 0);
  });

  it('98体で てまりの つえ（年こしの ぬしは いらない）', () => {
    const seen = seenOf(roads98);
    assert.equal(allRoadsReward(seenOf(roads98.slice(1)), newPlay()).done, false);
    assert.equal(allRoadsReward(seen, newPlay()).done, true);
    assert.equal(claimableZukan(seen, newPlay()), 8);
    assert.deepEqual(itemCounts(claimZukan(newPlay(), seen, 'zukan:98', AT)), { 'tool-temari': 1 });
  });
});

describe('控えめな しるし', () => {
  const base = { days: {}, dailyGoalSteps: 3000, game: newGame(1), play: newPlay() };
  it('もらえるものが 無ければ 出ない', () => {
    assert.deepEqual(newsOf(base, '2026-12-25'), NO_NEWS);
    assert.deepEqual(newsOf({ ...base, play: undefined }, '2026-12-25'), NO_NEWS);
  });
  it('図鑑 → たから、おだい → みんな、称号 → 記録', () => {
    assert.equal(newsOf({ ...base, game: { ...base.game, seen: seenOf(road1) } }, '2026-12-25').treasure, true);
    const days = { '2026-12-20': 6000 };
    const news = newsOf({ ...base, days }, '2026-12-25');
    assert.deepEqual([news.together, news.records], [true, true]);
  });
});

describe('使い方の 案内', () => {
  const fresh = { days: {}, game: newGame(1), play: undefined, sample: false };
  it('はじめて 登録した人に だけ。歩いた人・見た人・見本の 人には 出さない', () => {
    assert.equal(needsTutorial(fresh), true);
    assert.equal(needsTutorial({ ...fresh, days: { '2026-12-25': 10 } }), false);
    assert.equal(needsTutorial({ ...fresh, game: { ...fresh.game, totalSteps: 10 } }), false);
    assert.equal(needsTutorial({ ...fresh, sample: true }), false);
    const play = keepTutorial(newPlay(), AT);
    assert.equal(needsTutorial({ ...fresh, play }), false);
    assert.equal(keepTutorial(play, new Date(0)), play);
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { TITLES } from '../data/titles.ts';
import { AREA_STEPS, clearPending, LAP_STEPS, newGame, walk } from './game.ts';
import { mergePlay, newPlay, type PlayState } from './play.ts';
import { keepTitles, newTitles, restedCount, titleProgress, titleProgressText, titleStates } from './titles.ts';

const AT = new Date(2026, 11, 25, 10, 0);
const user = (days: Record<string, number> = {}, steps = 0, play?: PlayState) => ({ days, dailyGoalSteps: 3000, game: clearPending(walk(newGame(7), steps)), play });
const ids = (u: ReturnType<typeof user>) => newTitles(u).map((t) => t.id);
const decDays = (list: number[], steps: number) => Object.fromEntries(list.map((d) => [`2026-12-${String(d).padStart(2, '0')}`, steps]));

describe('称号', () => {
  it('id と 名前が 重ならない', () => {
    assert.equal(new Set(TITLES.map((t) => t.id)).size, TITLES.length);
    assert.equal(new Set(TITLES.map((t) => t.name)).size, TITLES.length);
  });

  it('まだ 歩いていない人は なし。歩いた その日に いちばん はじめの 称号', () => {
    assert.deepEqual(ids(user()), []);
    assert.deepEqual(ids(user({ '2026-12-25': 30 }, 30)), [TITLES[0].id]);
  });

  it('1日 500歩を 休み休み 14日でも、いくつも もらえる', () => {
    const list = [1, 2, 4, 5, 7, 9, 11, 12, 14, 16, 18, 20, 22, 24];
    const got = ids(user(decDays(list, 500), 7000));
    for (const id of ['ippo', 'mikka', 'yasumi', 'nanoka', 'goaisatsu', 'nishukan']) assert.ok(got.includes(id), id);
  });

  it('「1万歩を 10日」は つづけなくても よい', () => {
    assert.ok(!ids(user(decDays([1, 3, 5, 7, 9, 11, 13, 15, 17], 10_000))).includes('ichiman-10'));
    assert.ok(ids(user(decDays([1, 3, 5, 7, 9, 11, 13, 15, 17, 25], 10_000))).includes('ichiman-10'));
  });

  it('休んだ あとに また 歩いた 回数：つづけて 歩いた日と はじめの日は 数えない。月を またいでも 正しい', () => {
    assert.equal(restedCount({}), 0);
    assert.equal(restedCount({ '2026-11-30': 500, '2026-12-01': 500 }), 0);
    assert.equal(restedCount({ '2026-11-30': 500, '2026-12-02': 500, '2026-12-03': 500, '2026-12-09': 500 }), 2);
    // 100歩より 少ない日は 休み
    assert.equal(restedCount({ '2026-12-01': 500, '2026-12-02': 20, '2026-12-03': 500 }), 1);
  });

  it('道を 歩きおえると、道の 称号', () => {
    assert.ok(!ids(user({}, AREA_STEPS - 1)).includes('michi-1'));
    assert.ok(ids(user({}, AREA_STEPS)).includes('michi-1'));
    assert.ok(ids(user({}, LAP_STEPS)).includes('michi-7'));
  });

  it('スタンプの 数で もらえる', () => {
    const stamps = Object.fromEntries([1, 2, 3, 4, 5].map((d) => [`2026-12-0${d}`, 'x']));
    assert.ok(ids(user({}, 0, { ...newPlay(), stamps })).includes('stamp-5'));
  });

  it('一度 もらったものは、記録が へっても 消えない。日時も 変わらない', () => {
    const play = keepTitles(newPlay(), ['ippo'], AT);
    const later = keepTitles(play, ['ippo', 'mikka'], new Date(AT.getTime() + 1000));
    assert.equal(later.titles.ippo, AT.toISOString());
    assert.equal(keepTitles(later, ['ippo', 'mikka'], AT), later);
    const state = titleStates(user({}, 0, later));
    assert.ok(state.find((t) => t.def.id === 'mikka')!.earned);
    assert.deepEqual(ids(user({}, 0, later)), []);
    assert.deepEqual(Object.keys(mergePlay(newPlay(), later).titles).sort(), ['ippo', 'mikka']);
  });

  it('節目の 称号は ものも いっしょに もらえる。2回 残しても・2つの 端末でも 1つ', () => {
    const a = keepTitles(newPlay(), ['ippo', 'hitotsuki'], AT);
    assert.deepEqual(a.gains, [{ id: 'title:hitotsuki', at: AT.toISOString(), item: 'hat-hanagasa', from: 'title' }]);
    assert.equal(mergePlay(a, keepTitles(newPlay(), ['hitotsuki'], new Date(0))).gains.length, 1);
  });

  it('いま どれくらいかを、せかさない 言い方で 出す', () => {
    const def = TITLES.find((t) => t.id === 'ichiman')!;
    const p = titleProgress(def.rule, user({ '2026-12-25': 4200 }, 4200));
    assert.equal(titleProgressText({ def, ...p }), 'いま 4,200歩 ／ 10,000歩');
  });
});

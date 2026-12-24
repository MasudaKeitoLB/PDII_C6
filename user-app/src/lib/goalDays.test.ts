// 日ごとの 目標・達成・スタンプ・平均の テスト（npm test）

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, dayKey, lastDays } from './dates.ts';
import { newGame } from './game.ts';
import { averageSteps, firstMonth, goalOn, monthDays, normalizeDayGoals, pressStamp, reachedOn, streakDays, withGoal } from './goalDays.ts';
import { newPlay, playOf } from './play.ts';
import { buildSampleUsers } from './sampleData.ts';
import type { AppUser } from './types.ts';

const TODAY = new Date(2026, 11, 25, 10, 30);
const key = (ago: number) => dayKey(addDays(TODAY, -ago));
type U = Pick<AppUser, 'days' | 'dailyGoalSteps' | 'dayGoals' | 'play' | 'registeredAt' | 'game'>;
const user = (over: Partial<U> = {}): U => ({ days: {}, dailyGoalSteps: 3000, registeredAt: new Date(2026, 10, 3).toISOString(), game: newGame(1), ...over });

test('目標を 上げても、過ぎた日の 達成は 消えない（日ごとの 目標の 記録が 無い 前の版の 人も）', () => {
  const before = user({ days: { [key(2)]: 3500, [key(1)]: 2900 } });
  assert.deepEqual([reachedOn(before, key(2)), reachedOn(before, key(1))], [true, false]);
  const after = withGoal(before, 5000, TODAY);
  assert.deepEqual([reachedOn(after, key(2)), reachedOn(after, key(1))], [true, false]);
  assert.equal(goalOn(after, key(2)), 3000);
  assert.equal(goalOn(after, key(0)), 5000);
});

test('目標を 下げても、過ぎた日が あとから 達成に なることは ない', () => {
  const after = withGoal(user({ days: { [key(1)]: 2900 } }), 2000, TODAY);
  assert.equal(reachedOn(after, key(1)), false);
  assert.deepEqual(playOf(after).stamps, {});
});

test('目標を 下げた日：もう 届いていれば その場で スタンプを 押す。届いていなければ 押さない', () => {
  assert.equal(playOf(withGoal(user({ days: { [key(0)]: 2500 } }), 2000, TODAY)).stamps[key(0)], TODAY.toISOString());
  assert.deepEqual(playOf(withGoal(user({ days: { [key(0)]: 1900 } }), 2000, TODAY)).stamps, {});
});

test('スタンプを 押した日は、その日の うちに 目標を 上げても 達成の まま。2回は 押さない', () => {
  const pressed = pressStamp(user({ days: { [key(0)]: 3000 } }), TODAY);
  assert.equal(pressStamp(pressed, addDays(TODAY, 0)), pressed);
  const raised = withGoal(pressed, 5000, new Date(2026, 11, 25, 20, 0));
  assert.equal(reachedOn(raised, key(0)), true);
  assert.equal(playOf(raised).stamps[key(0)], TODAY.toISOString());
});

test('歩いていない日は、目標が いくつでも 達成に しない', () => {
  assert.equal(reachedOn(user({ dailyGoalSteps: 0 }), key(0)), false);
});

test('続いた日数：今日が まだなら きのうまで。1日 あくと そこまで', () => {
  const days = { [key(1)]: 3000, [key(2)]: 4000, [key(4)]: 9000 };
  assert.equal(streakDays(user({ days }), TODAY), 2);
  assert.equal(streakDays(user({ days: { ...days, [key(0)]: 3000 } }), TODAY), 3);
  assert.equal(streakDays(user({ days: { [key(2)]: 4000 } }), TODAY), 0);
  assert.equal(streakDays(user(), TODAY), 0);
});

test('続いた日数：月や 年を またいでも 数える', () => {
  const newYear = new Date(2027, 0, 2, 8, 0);
  const days = Object.fromEntries([0, 1, 2, 3].map((n) => [dayKey(addDays(newYear, -n)), 3000]));
  assert.equal(streakDays(user({ days }), newYear), 4);
});

test('こよみ：月の 日数（うるう年も）。もどせるのは はじめての 記録が ある月まで', () => {
  assert.equal(monthDays(2026, 11).length, 31);
  assert.equal(monthDays(2028, 1).length, 29);
  assert.equal(monthDays(2027, 1).length, 28);
  assert.equal(dayKey(firstMonth(user(), TODAY)), '2026-11-01');
  assert.equal(dayKey(firstMonth(user({ days: { '2026-09-30': 10 } }), TODAY)), '2026-09-01');
  assert.equal(dayKey(firstMonth(user({ registeredAt: 'x', play: { ...newPlay(), stamps: { '2026-12-01': 'x' } } }), TODAY)), '2026-12-01');
});

test('日ごとの 目標を 直す：正しい 分だけ 残す', () => {
  assert.deepEqual(normalizeDayGoals({ '2026-12-25': 5000, '2026-02-30': 5000, x: 1, '2026-12-24': '5000', '2026-12-23': Number.NaN, '2026-12-22': 0 }), { '2026-12-25': 5000 });
  for (const raw of [null, undefined, 3, [5000]]) assert.deepEqual(normalizeDayGoals(raw), {});
});

test('1日の平均：登録した 初日は その日だけ、3日目は 3日で 割る。30日より 前の 登録なら 今までどおり', () => {
  const period = (n: number, days: Record<string, number>) => lastDays(TODAY, n).map((date) => ({ date, steps: days[dayKey(date)] ?? 0 }));
  const at = (ago: number) => addDays(TODAY, -ago).toISOString();
  for (const n of [7, 30]) {
    assert.equal(averageSteps(period(n, { [key(0)]: 3000 }), at(0)), 3000, `初日 ${n}`);
    assert.equal(averageSteps(period(n, { [key(0)]: 3000, [key(2)]: 3000 }), at(2)), 2000, `3日目 ${n}`);
    assert.equal(averageSteps(period(n, { [key(0)]: 3000 }), at(60)), Math.round(3000 / n), `前から ${n}`);
    assert.equal(averageSteps(period(n, {}), at(0)), 0);
  }
  // 登録より 前の 記録（別の端末の 記録・デモの 30日分）が あるときは、その日から
  assert.equal(averageSteps(period(7, { [key(0)]: 4000, [key(3)]: 4000 }), at(0)), 2000);
  assert.equal(averageSteps(period(7, { [key(0)]: 700 }), 'こわれた日時'), 100);
});

test('山田 花子さんの 1か月の平均は 4,202歩の まま（Figma の 数）', () => {
  const yamada = buildSampleUsers(TODAY).find((u) => u.id === 's-yamada')!;
  const days = lastDays(TODAY, 30).map((date) => ({ date, steps: yamada.days[dayKey(date)] ?? 0 }));
  assert.equal(averageSteps(days, yamada.registeredAt), 4202);
});

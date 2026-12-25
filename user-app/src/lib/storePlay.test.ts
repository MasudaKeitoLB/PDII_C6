// 歩く・目標・ガチャが 記録に どう 入るかの テスト（npm test）。node では 保存先が 無いので メモリの中だけで 動く

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { addDays, dayKey } from './dates.ts';
import { GACHA_COST, gachaResult } from './gacha.ts';
import { STEPS_PER_ENEMY, normalizeGame } from './game.ts';
import { reachedOn, stampDays } from './goalDays.ts';
import { playOf, pointBalance } from './play.ts';
import { TITLES } from '../data/titles.ts';
import { titleProgress, titleStates } from './titles.ts';
import { adoptServerGoal, adoptServerUser, drawGacha, findUser, finishAdventure, recordSteps, registerAppUser, resetAll, setGoal } from './store.ts';

const DAY1 = new Date(2026, 11, 24, 9, 0);
const DAY2 = addDays(DAY1, 1);
const K1 = dayKey(DAY1);
const K2 = dayKey(DAY2);
const profile = { name: '新井 一郎', birthday: { year: 1950, month: 4, day: 1 }, letter: 'A', nickname: 'いちろう', gender: 'male' as const, heightCm: 165, weightKg: 60, dailyGoalSteps: 3000 };
let id = '';
const me = () => findUser(id)!;

beforeEach(() => {
  resetAll(DAY1);
  id = registerAppUser(profile, true, DAY1).id;
});

test('目標に 届いたときに 1回だけ スタンプを 押し、成果にも 1つ と出す', () => {
  recordSteps(id, 2999, DAY1);
  assert.deepEqual(playOf(me()).stamps, {});
  assert.equal(me().game.pending?.stamps, undefined);
  const at = new Date(2026, 11, 24, 15, 0);
  recordSteps(id, 1, at);
  assert.deepEqual(playOf(me()).stamps, { [K1]: at.toISOString() });
  recordSteps(id, 4000, new Date(2026, 11, 24, 18, 0));
  assert.deepEqual(playOf(me()).stamps, { [K1]: at.toISOString() });
  assert.equal(me().game.pending?.stamps, 1);
  finishAdventure(id);
  recordSteps(id, 10, new Date(2026, 11, 24, 19, 0));
  assert.equal(me().game.pending?.stamps, undefined, '見おわった あとは もう 出さない');
});

test('目標を 上げても 過ぎた日の スタンプと 達成は 残る。サーバーで 変わった 目標も 同じ（M-09）', () => {
  recordSteps(id, 3500, DAY1);
  setGoal(id, 5000, DAY2);
  recordSteps(id, 3500, DAY2);
  assert.deepEqual([reachedOn(me(), K1), reachedOn(me(), K2)], [true, false]);
  assert.deepEqual(me().dayGoals, { [K1]: 3000, [K2]: 5000 });
  adoptServerGoal(id, 3400, DAY2.toISOString(), DAY2);
  assert.deepEqual(me().dayGoals, { [K1]: 3000, [K2]: 3400 });
  assert.equal(reachedOn(me(), K2), true, '下げた日は もう 届いているので その場で 押す');
});

test('別の端末で 歩いた分を 合わせて 今日の 目標に 届いたら スタンプを 押す（そのあと 目標を 上げても 消えない）', () => {
  recordSteps(id, 1000, DAY1);
  const u = me();
  adoptServerUser(
    {
      userId: id,
      registeredAt: u.registeredAt,
      lastReceivedAt: DAY1.toISOString(),
      facilityId: null,
      careManagerId: null,
      profile: { name: u.name, birthday: '1950-04-01', letter: u.letter, nickname: u.nickname, gender: u.gender, heightCm: u.heightCm, weightKg: u.weightKg, dailyGoalSteps: 3000, textSize: 'normal' },
      shares: {},
      days: [{ date: K1, mine: 1000, total: 3200 }],
      game: null,
    },
    DAY1,
  );
  assert.equal(me().days[K1], 3200);
  setGoal(id, 5000, DAY1);
  assert.deepEqual([reachedOn(me(), K1), Object.keys(playOf(me()).stamps)], [true, [K1]]);
});

const stampTitle = TITLES.find((t) => t.id === 'stamp-5')!;

test('スタンプの 称号：目標に 届いた日が ふえると すすみ、5日で もらえる。あとで 目標を 上げても へらない', () => {
  for (let day = 0; day < 5; day += 1) {
    const at = addDays(DAY1, day);
    assert.equal(titleStates(me()).find((t) => t.def === stampTitle)!.earned, false, `${day}日`);
    recordSteps(id, 3100, at);
    recordSteps(id, 500, at); // 同じ日に もう1回 歩いても 1日
    assert.equal(titleProgress(stampTitle.rule, me()).value, day + 1);
  }
  assert.equal(titleStates(me()).find((t) => t.def === stampTitle)!.earned, true);
  setGoal(id, 8000, addDays(DAY1, 5));
  assert.equal(titleProgress(stampTitle.rule, me()).value, 5);
});

test('スタンプの 称号：こよみの 花まると 同じ 数。スタンプが できる 前に 達成した日（前の版の 記録）も 数える', () => {
  const yamada = findUser('s-yamada')!;
  assert.deepEqual(playOf(yamada).stamps, {});
  const shown = Object.keys(yamada.days).filter((key) => reachedOn(yamada, key)).length;
  assert.ok(shown > 0);
  assert.equal(titleProgress(stampTitle.rule, yamada).value, shown);
  assert.equal(stampDays(yamada).length, shown);
});

test('その日の 目標は 歩きはじめに 残し、あとから 歩いても 書きかえない', () => {
  recordSteps(id, 100, DAY2);
  assert.equal(me().dayGoals?.[K2], 3000);
});

test('歩くと 落としものが 手に入り、成果の 分と 記録が 合う。見おわると 成果から 消えて ものは 残る', () => {
  // 出会いは 人ごとに ちがうので、目標（3,000歩）に 届いて 落としものが 出るまで 歩く
  let walked = 0;
  while ((playOf(me()).gains.length === 0 || walked < 3000) && walked < 100_000) {
    recordSteps(id, STEPS_PER_ENEMY, DAY1);
    walked += STEPS_PER_ENEMY;
  }
  const { gains } = playOf(me());
  assert.ok(gains.length > 0);
  const ids = gains.map((g) => g.id);
  assert.deepEqual(me().game.pending?.drops, ids);
  // 保存して 読みなおしても 成果の 落としものと スタンプは 消えない
  const saved = normalizeGame(JSON.parse(JSON.stringify(me().game)));
  assert.deepEqual([saved.pending?.drops, saved.pending?.stamps], [ids, 1]);
  finishAdventure(id);
  assert.equal(me().game.pending, null);
  assert.deepEqual(playOf(me()).gains, gains);
});

test('ガチャ：同じ しるしで 2回 呼んでも 1回だけ 引く。足りなければ 引けない', () => {
  drawGacha(id, 'one', DAY1);
  assert.equal(gachaResult(playOf(me()), 'one'), null, '0ポイントでは 引けない');
  recordSteps(id, STEPS_PER_ENEMY * 3, DAY1);
  const had = pointBalance(me());
  assert.ok(had >= GACHA_COST);
  const drops = playOf(me()).gains.length;
  drawGacha(id, 'one', DAY1);
  drawGacha(id, 'one', DAY1);
  const result = gachaResult(playOf(me()), 'one');
  assert.ok(result);
  // 落としもので もう 持っていた ものなら、その分 もどる
  assert.equal(pointBalance(me()), had - GACHA_COST + result.refund);
  assert.equal(playOf(me()).gains.length, drops + 1);
});

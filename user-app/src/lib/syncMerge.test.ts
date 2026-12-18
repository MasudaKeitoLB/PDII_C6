// サーバーとの 記録の合わせ方の テスト（npm test）

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newGame } from './game.ts';
import {
  birthdayText,
  compareGame,
  mergeDays,
  mergeGame,
  mineOf,
  parsePulled,
  parseServerGoal,
  shouldAdoptServerGoal,
  toRegisterPayload,
  toWireGame,
  toWireProfilePatch,
  userFromPulled,
} from './syncMerge.ts';
import type { AppUser, GameState } from './types.ts';

const ID = 'a0000000-0000-4000-8000-000000000001';
const DEFAULTS = { facilityId: 'facility-default', careManagerId: 'cm-default' };

const game = (over: Partial<GameState> = {}): GameState => ({ ...newGame(7), ...over });

function makeUser(over: Partial<AppUser> = {}): AppUser {
  return {
    name: '山田 花子',
    birthday: { year: 1947, month: 5, day: 3 },
    letter: 'H',
    nickname: 'はなこ',
    gender: 'female',
    heightCm: 152,
    weightKg: 50,
    dailyGoalSteps: 5000,
    id: ID,
    kana: null,
    careLevel: null,
    facilityId: 'f1',
    careManagerId: 'cm1',
    shares: { facility: { agreed: true, changedAt: '2026-12-01T00:00:00.000Z' }, careManager: { agreed: false, changedAt: '2026-12-01T00:00:00.000Z' } },
    textSize: 'normal',
    days: { '2026-12-03': 1000 },
    lastSyncAt: '2026-12-03T10:00:00.000Z',
    game: game({ totalSteps: 1000, pos: 1000, level: 2 }),
    registeredAt: '2026-12-01T00:00:00.000Z',
    sample: false,
    ...over,
  };
}

/** サーバーが 返す 形（hoho_login_user / hoho_pull_user の user） */
function serverUser(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    userId: ID,
    registeredAt: '2026-12-01T00:00:00+00:00',
    profile: { name: '山田 花子', birthday: '1947-05-03', letter: 'H', nickname: 'はなこ', gender: 'female', heightCm: 152.5, weightKg: 50, dailyGoalSteps: 5000, textSize: 'large' },
    facilityId: 'f9',
    careManagerId: null,
    shares: { facility: { agreed: true, changedAt: '2026-12-02T00:00:00+00:00' } },
    game: { seed: 7, totalSteps: 5000, lap: 1, pos: 5000, level: 4, exp: 100, points: 300, seen: { 'enemy-x': 2 } },
    days: [
      { date: '2026-12-03', mine: 0, total: 4000 },
      { date: '2026-12-04', mine: 800, total: 900 },
    ],
    lastReceivedAt: '2026-12-04T01:00:00+00:00',
    ...over,
  };
}

test('birthdayText：YYYY-MM-DD（ゼロうめ）', () => {
  assert.equal(birthdayText({ year: 1947, month: 5, day: 3 }), '1947-05-03');
  assert.equal(birthdayText({ year: 2001, month: 12, day: 31 }), '2001-12-31');
});

test('toWireGame：画面用の pending は 送らない。seen は コピーする', () => {
  const g = game({ totalSteps: 10, seen: { 'enemy-a': 1 } as GameState['seen'], pending: { steps: 10, enemies: [], exp: 0, points: 0, fromLevel: 1, toLevel: 1, boss: null, clearedAreas: [], rares: [] } });
  const wire = toWireGame(g);
  assert.ok(!('pending' in wire) && !('v' in wire));
  assert.deepEqual(wire.seen, g.seen);
  assert.notEqual(wire.seen, g.seen);
});

test('toRegisterPayload：サーバーの 関数が 読む 形（誕生日・共有・ゲーム・登録日時）', () => {
  const p = toRegisterPayload(makeUser());
  assert.equal(p.profile.birthday, '1947-05-03');
  assert.equal(p.profile.letter, 'H');
  assert.equal(p.profile.facilityId, 'f1');
  assert.equal(p.registeredAt, '2026-12-01T00:00:00.000Z');
  assert.equal(p.shares.facility.agreed, true);
  assert.equal(p.game.totalSteps, 1000);
});

test('compareGame：（累計の歩数, 何巡り目）で くらべる', () => {
  assert.ok(compareGame(game({ totalSteps: 10 }), game({ totalSteps: 5 })) > 0);
  assert.ok(compareGame(game({ totalSteps: 5 }), game({ totalSteps: 10, lap: 1 })) < 0);
  assert.ok(compareGame(game({ totalSteps: 10, lap: 2 }), game({ totalSteps: 10, lap: 1 })) > 0);
  assert.equal(compareGame(game({ totalSteps: 10 }), game({ totalSteps: 10 })), 0);
});

test('mergeGame：先へ進んでいるほうを 残し、会った敵は 敵ごとに 大きいほう', () => {
  const local = game({ totalSteps: 100, pos: 100, level: 2, seen: { a: 3, b: 1 } as GameState['seen'] });
  const remote = game({ totalSteps: 500, pos: 500, level: 3, seen: { b: 4, c: 2 } as GameState['seen'] });
  const merged = mergeGame(local, remote);
  assert.equal(merged.totalSteps, 500);
  assert.equal(merged.level, 3);
  assert.deepEqual(merged.seen, { a: 3, b: 4, c: 2 });
  // 入れかえても 同じ結果
  assert.deepEqual(mergeGame(remote, local).seen, merged.seen);
  assert.equal(mergeGame(remote, local).totalSteps, 500);
});

test('mergeGame：同じ歩数なら 端末のほうを 残す。pending は 端末のものだけ', () => {
  const pending = { steps: 5, enemies: [], exp: 0, points: 0, fromLevel: 1, toLevel: 1, boss: null, clearedAreas: [], rares: [] };
  const local = game({ totalSteps: 100, pending });
  const remote = game({ totalSteps: 100, points: 99 });
  const merged = mergeGame(local, remote);
  assert.equal(merged.points, 0);
  assert.deepEqual(merged.pending, pending);
  // サーバーのほうが 進んでいるときは 端末の pending は もちこさない
  assert.equal(mergeGame(local, game({ totalSteps: 200 })).pending, null);
});

test('mergeGame：次の巡りに 入った記録（lap が 大きい）は 歩数が 同じでも 勝つ', () => {
  const merged = mergeGame(game({ totalSteps: 100, lap: 1 }), game({ totalSteps: 100, lap: 2, pos: 0 }));
  assert.equal(merged.lap, 2);
});

test('parsePulled：サーバーの返事を 取りこめる形に する', () => {
  const p = parsePulled(serverUser());
  assert.ok(p);
  assert.equal(p.userId, ID);
  assert.equal(p.profile.heightCm, 152.5);
  assert.equal(p.profile.textSize, 'large');
  assert.deepEqual(p.shares.facility, { agreed: true, changedAt: '2026-12-02T00:00:00+00:00' });
  assert.equal(p.shares.careManager, undefined);
  assert.equal(p.facilityId, 'f9');
  assert.equal(p.careManagerId, null);
  assert.equal(p.days.length, 2);
});

test('parsePulled：形が ちがう・足りない返事は null（こわれた値を 使わない）', () => {
  assert.equal(parsePulled(null), null);
  assert.equal(parsePulled('x'), null);
  assert.equal(parsePulled({}), null);
  assert.equal(parsePulled(serverUser({ userId: 5 })), null);
  assert.equal(parsePulled(serverUser({ profile: { name: '山田 花子', birthday: '1947/05/03', nickname: 'はなこ', heightCm: 1, weightKg: 1, dailyGoalSteps: 1 } })), null);
  assert.equal(parsePulled(serverUser({ profile: { name: '山田 花子', birthday: '1947-05-03', nickname: 'はなこ', heightCm: '152', weightKg: 1, dailyGoalSteps: 1 } })), null);
});

test('parsePulled：日ごとの歩数の うち こわれた行だけを 捨てる', () => {
  const p = parsePulled(serverUser({ days: [{ date: '2026-12-03', mine: 1, total: 2 }, { date: 'x', mine: 1, total: 2 }, { date: '2026-12-04', mine: 'a', total: 2 }, null, { date: '2026-12-05', mine: -5, total: 7 }] }));
  assert.deepEqual(p?.days, [
    { date: '2026-12-03', mine: 1, total: 2 },
    { date: '2026-12-05', mine: 0, total: 7 },
  ]);
});

test('mergeDays：端末の値と サーバーの合計の 大きいほう（へらない）', () => {
  const merged = mergeDays({ '2026-12-03': 5000, '2026-12-04': 100 }, [
    { date: '2026-12-03', mine: 0, total: 4000 },
    { date: '2026-12-04', mine: 800, total: 900 },
    { date: '2026-12-05', mine: 0, total: 50 },
  ]);
  assert.deepEqual(merged, { '2026-12-03': 5000, '2026-12-04': 900, '2026-12-05': 50 });
});

test('mineOf：この端末で 記録した分（0 は 入れない）', () => {
  assert.deepEqual(
    mineOf([
      { date: '2026-12-03', mine: 0, total: 4000 },
      { date: '2026-12-04', mine: 800, total: 900 },
    ]),
    { '2026-12-04': 800 },
  );
});

test('userFromPulled：この端末に いない人は サーバーの記録から 作る（歩数・敵の記録が 残る）', () => {
  const pulled = parsePulled(serverUser());
  assert.ok(pulled);
  const u = userFromPulled(pulled, null, DEFAULTS);
  assert.equal(u.id, ID);
  assert.deepEqual(u.birthday, { year: 1947, month: 5, day: 3 });
  assert.equal(u.name, '山田 花子');
  assert.equal(u.textSize, 'large');
  assert.equal(u.facilityId, 'f9');
  assert.equal(u.careManagerId, 'cm-default');
  assert.equal(u.sample, false);
  assert.equal(u.registeredAt, '2026-12-01T00:00:00+00:00');
  assert.equal(u.shares.facility.agreed, true);
  assert.deepEqual(u.shares.careManager.agreed, false);
  assert.deepEqual(u.days, { '2026-12-03': 4000, '2026-12-04': 900 });
  assert.equal(u.lastSyncAt, '2026-12-04T01:00:00+00:00');
  // v がない サーバーの記録でも 古い記録あつかいに ならず、歩数・位置・敵の記録が そのまま 入る
  assert.equal(u.game.v, 3);
  assert.equal(u.game.totalSteps, 5000);
  assert.equal(u.game.pos, 5000);
  assert.equal(u.game.points, 300);
  assert.equal(u.game.seed, 7);
  assert.equal(u.game.pending, null);
});

test('userFromPulled：サーバーに ゲームの記録が ない人は 初めの ゲームに する', () => {
  const pulled = parsePulled(serverUser({ game: null }));
  assert.ok(pulled);
  const u = userFromPulled(pulled, null, DEFAULTS);
  assert.equal(u.game.totalSteps, 0);
  assert.equal(u.game.lap, 1);
});

test('userFromPulled：この端末に 同じ人が いれば 歩数とゲームだけ 合わせ、プロフィールは 端末のものを 残す', () => {
  const pulled = parsePulled(serverUser());
  assert.ok(pulled);
  const local = makeUser({ nickname: 'はなちゃん', days: { '2026-12-03': 6000 }, game: game({ totalSteps: 100 }) });
  const u = userFromPulled(pulled, local, DEFAULTS);
  assert.equal(u.nickname, 'はなちゃん');
  assert.equal(u.days['2026-12-03'], 6000);
  assert.equal(u.days['2026-12-04'], 900);
  assert.equal(u.game.totalSteps, 5000);
  assert.equal(u.lastSyncAt, '2026-12-04T01:00:00+00:00');
});

// ---------- 目標歩数（管理者が 変えた目標を 本人の 端末に 届ける。M-19） ----------

test('toWireProfilePatch：目標歩数は プロフィールの変更に 入れない（目標は 目標だけで 送る）', () => {
  const patch = toWireProfilePatch(makeUser({ dailyGoalSteps: 7000, textSize: 'large' }));
  assert.deepEqual(patch, { name: '山田 花子', nickname: 'はなこ', heightCm: 152, weightKg: 50, textSize: 'large' });
  assert.ok(!('dailyGoalSteps' in patch));
});

test('parseServerGoal：hoho_pull_goal の 返事を 読む。形が ちがえば null', () => {
  assert.deepEqual(parseServerGoal({ status: 'ok', dailyGoalSteps: 5500, goalChangedAt: '2026-12-18T01:02:03.456789+00:00' }), {
    dailyGoalSteps: 5500,
    goalChangedAt: '2026-12-18T01:02:03.456789+00:00',
  });
  assert.deepEqual(parseServerGoal({ status: 'ok', dailyGoalSteps: 5000, goalChangedAt: null }), { dailyGoalSteps: 5000, goalChangedAt: null });
  assert.equal(parseServerGoal(null), null);
  assert.equal(parseServerGoal({ dailyGoalSteps: '5500', goalChangedAt: null }), null);
  assert.equal(parseServerGoal({ dailyGoalSteps: 5500.5, goalChangedAt: null }), null);
  assert.equal(parseServerGoal({ dailyGoalSteps: 50, goalChangedAt: null }), null);
  assert.equal(parseServerGoal({ dailyGoalSteps: 5500, goalChangedAt: 'きのう' }), null);
  assert.equal(parseServerGoal({ dailyGoalSteps: 5500 }), null);
});

test('shouldAdoptServerGoal：サーバーで あとから 変わった目標だけを 取りこむ', () => {
  const local = { dailyGoalSteps: 5000, goalChangedAt: '2026-12-18T01:00:00.000Z' };
  // 管理者が あとで 変えた → 取りこむ
  assert.equal(shouldAdoptServerGoal(local, { dailyGoalSteps: 5500, goalChangedAt: '2026-12-18T02:00:00+00:00' }, false), true);
  // 本人が あとで 変えた（サーバーのほうが 古い） → 取りこまない
  assert.equal(shouldAdoptServerGoal(local, { dailyGoalSteps: 5500, goalChangedAt: '2026-12-18T00:30:00+00:00' }, false), false);
  // 値が 同じ → 取りこまない
  assert.equal(shouldAdoptServerGoal(local, { dailyGoalSteps: 5000, goalChangedAt: '2026-12-18T02:00:00+00:00' }, false), false);
  // サーバーで だれも 変えていない → 取りこまない
  assert.equal(shouldAdoptServerGoal(local, { dailyGoalSteps: 5500, goalChangedAt: null }, false), false);
  // まだ送っていない 目標の変更が ある → 取りこまない
  assert.equal(shouldAdoptServerGoal(local, { dailyGoalSteps: 5500, goalChangedAt: '2026-12-18T02:00:00+00:00' }, true), false);
  // 前の版の 記録（端末で 変えた日時が ない） → サーバーを 正とする
  assert.equal(shouldAdoptServerGoal({ dailyGoalSteps: 5000 }, { dailyGoalSteps: 5500, goalChangedAt: '2026-12-18T02:00:00+00:00' }, false), true);
  assert.equal(shouldAdoptServerGoal({ dailyGoalSteps: 5000, goalChangedAt: 'こわれた値' }, { dailyGoalSteps: 5500, goalChangedAt: '2026-12-18T02:00:00+00:00' }, false), true);
});

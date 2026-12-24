// サーバーに送る 変更の ためかたの テスト（npm test）

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { newGame } from './game.ts';
import { newToken, newUuid } from './ids.ts';
import { takeBatch } from './outbox.ts';
import {
  ackSent,
  adoptAccount,
  clearSyncData,
  getAccount,
  getSyncData,
  isTracked,
  isUuid,
  markRegistered,
  onQueued,
  hasPendingGoal,
  removeAccount,
  setAccountState,
  setLeaving,
  trackGame,
  trackGoal,
  trackProfile,
  trackRegister,
  trackShare,
  trackSteps,
} from './syncQueue.ts';
import type { AppUser } from './types.ts';

function makeUser(over: Partial<AppUser> = {}): AppUser {
  const id = over.id ?? newUuid();
  return {
    name: '山田 花子',
    birthday: { year: 1947, month: 5, day: 3 },
    letter: 'H',
    nickname: 'はなこ',
    gender: 'female',
    heightCm: 152,
    weightKg: 50,
    dailyGoalSteps: 5000,
    id,
    kana: null,
    careLevel: null,
    facilityId: 'f1',
    careManagerId: null,
    shares: { facility: { agreed: true, changedAt: '2026-12-01T00:00:00.000Z' }, careManager: { agreed: false, changedAt: '2026-12-01T00:00:00.000Z' } },
    textSize: 'normal',
    days: {},
    lastSyncAt: null,
    game: newGame(1),
    registeredAt: '2026-12-01T00:00:00.000Z',
    sample: false,
    ...over,
  };
}

beforeEach(() => {
  onQueued(null);
  clearSyncData();
});

test('isUuid：UUID だけを 通す（サンプルや 古い形の ID は 通さない）', () => {
  assert.ok(isUuid(newUuid()));
  assert.ok(!isUuid('s-yamada'));
  assert.ok(!isUuid('u_abc123'));
  assert.ok(!isUuid(''));
  assert.ok(!isUuid(null));
});

test('trackRegister：登録の中身と 合言葉を 持ち、すぐ送るよう 知らせる', () => {
  const calls: boolean[] = [];
  onQueued((urgent) => calls.push(urgent));
  const user = makeUser();
  trackRegister(user);
  const account = getAccount(user.id);
  assert.ok(account);
  assert.equal(account.registered, false);
  assert.equal(account.state, 'active');
  assert.match(account.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(account.register?.profile.name, '山田 花子');
  assert.deepEqual(calls, [true]);
  assert.ok(isTracked(user.id));
});

test('trackRegister：サンプル・UUID でない人・2回目は 何もしない', () => {
  trackRegister(makeUser({ sample: true }));
  trackRegister(makeUser({ id: 'u_old123' }));
  assert.equal(Object.keys(getSyncData().accounts).length, 0);
  const user = makeUser();
  trackRegister(user);
  const token = getAccount(user.id)?.token;
  trackRegister(user);
  assert.equal(getAccount(user.id)?.token, token);
});

test('trackSteps：この端末で 歩いた分が たまり、その日の合計が 1件の項目に なる', () => {
  const user = makeUser();
  trackRegister(user);
  trackSteps(user.id, '2026-12-04', 100, new Date('2026-12-04T01:00:00Z'));
  trackSteps(user.id, '2026-12-04', 50, new Date('2026-12-04T01:00:02Z'));
  trackSteps(user.id, '2026-12-05', 7, new Date('2026-12-05T01:00:00Z'));
  assert.deepEqual(getSyncData().localDays[user.id], { '2026-12-04': 150, '2026-12-05': 7 });
  const items = takeBatch(getSyncData().outbox, user.id);
  assert.equal(items.length, 2);
  assert.deepEqual(items[0].body, { type: 'day', date: '2026-12-04', steps: 150, at: '2026-12-04T01:00:02.000Z' });
  assert.equal(items[0].rev, 2);
});

test('trackSteps：1日の上限（サーバーの 100000）を こえない。0以下は 無視', () => {
  const user = makeUser();
  trackRegister(user);
  trackSteps(user.id, '2026-12-04', 99_990);
  trackSteps(user.id, '2026-12-04', 50);
  trackSteps(user.id, '2026-12-04', 0);
  trackSteps(user.id, '2026-12-04', -5);
  assert.equal(getSyncData().localDays[user.id]['2026-12-04'], 100_000);
});

test('追いかけていない人（登録していない・サンプル）の 変更は ためない', () => {
  const stranger = makeUser();
  trackSteps(stranger.id, '2026-12-04', 100);
  trackGame(stranger);
  trackProfile(stranger);
  trackShare(stranger.id, 'facility', true, '2026-12-04T00:00:00.000Z');
  assert.equal(getSyncData().outbox.length, 0);
});

test('trackGame・trackProfile・trackShare：項目ごとに 1件。ゲームには pending を 入れない', () => {
  const user = makeUser();
  trackRegister(user);
  trackGame(user);
  trackGame({ ...user, game: { ...user.game, totalSteps: 300, pos: 300 } });
  trackProfile({ ...user, nickname: 'はなちゃん' });
  trackShare(user.id, 'careManager', true, '2026-12-04T00:00:00.000Z');
  trackShare(user.id, 'careManager', false, '2026-12-04T00:01:00.000Z');
  const items = takeBatch(getSyncData().outbox, user.id);
  assert.equal(items.length, 3);
  const g = items.find((i) => i.body.type === 'game')?.body;
  assert.ok(g && g.type === 'game');
  assert.equal(g.game.totalSteps, 300);
  assert.ok(!('pending' in g.game));
  const s = items.find((i) => i.body.type === 'share')?.body;
  assert.ok(s && s.type === 'share');
  assert.equal(s.agreed, false);
  const p = items.find((i) => i.body.type === 'profile')?.body;
  assert.ok(p && p.type === 'profile');
  assert.equal(p.profile.nickname, 'はなちゃん');
});

test('変更が 積まれたときは 「あとで送る」と 知らせる（登録だけ すぐ）', () => {
  const calls: boolean[] = [];
  const user = makeUser();
  trackRegister(user);
  onQueued((urgent) => calls.push(urgent));
  trackSteps(user.id, '2026-12-04', 10);
  trackGame(user);
  assert.deepEqual(calls, [false, false]);
});

test('ackSent：送れた分を 消し、送っている間に かわった項目は 残す', () => {
  const user = makeUser();
  trackRegister(user);
  trackSteps(user.id, '2026-12-04', 10);
  const sent = takeBatch(getSyncData().outbox, user.id);
  trackSteps(user.id, '2026-12-04', 5);
  ackSent(sent);
  const rest = takeBatch(getSyncData().outbox, user.id);
  assert.equal(rest.length, 1);
  assert.equal((rest[0].body as { steps: number }).steps, 15);
  ackSent(rest);
  assert.equal(getSyncData().outbox.length, 0);
});

test('markRegistered：登録がすんだら 登録の中身を 手ばなす', () => {
  const user = makeUser();
  trackRegister(user);
  markRegistered(user.id);
  const account = getAccount(user.id);
  assert.equal(account?.registered, true);
  assert.equal(account?.register, null);
});

test('合言葉を 受けつけない人は 送らずに 歩数だけ 数えておき、入りなおすと 送る', () => {
  const user = makeUser();
  trackRegister(user);
  markRegistered(user.id);
  setAccountState(user.id, 'invalid');
  assert.equal(isTracked(user.id), false);
  trackSteps(user.id, '2026-12-04', 10);
  trackGame(user);
  assert.equal(getSyncData().outbox.length, 0);
  assert.equal(getSyncData().localDays[user.id]['2026-12-04'], 10);
  // 入りなおして 取りこむと また 追いかけ、サーバーに ない分を 送る
  adoptAccount(user.id, newToken(), {});
  assert.equal(getAccount(user.id)?.state, 'active');
  assert.ok(isTracked(user.id));
  const items = takeBatch(getSyncData().outbox, user.id);
  assert.equal(items.length, 1);
  assert.deepEqual({ ...items[0].body, at: undefined }, { type: 'day', date: '2026-12-04', steps: 10, at: undefined });
});

test('合言葉が 使えない 間の 見せる相手・目標・プロフィールの 変更は、項目ごとに 1件だけ ためておく（N-14）', () => {
  const user = makeUser();
  trackRegister(user);
  markRegistered(user.id);
  setAccountState(user.id, 'invalid');
  for (let i = 0; i < 20; i++) {
    trackShare(user.id, 'facility', i % 2 === 0, `2026-12-04T00:00:${String(i).padStart(2, '0')}.000Z`);
    trackGoal(user.id, 3000 + i, `2026-12-04T00:00:${String(i).padStart(2, '0')}.000Z`);
    trackProfile({ ...user, nickname: `${i}` });
  }
  const items = getSyncData().outbox;
  assert.deepEqual(items.map((x) => x.body.type).sort(), ['goal', 'profile', 'share']);
  const share = items.find((x) => x.body.type === 'share')?.body;
  assert.ok(share && share.type === 'share' && share.agreed === false);
  // 入りなおすと、ためた分を 送れるように なる
  adoptAccount(user.id, newToken(), {});
  assert.equal(takeBatch(getSyncData().outbox, user.id).length, 3);
});

test('登録を 拒まれた人の 変更は ためない（送る先が ない）', () => {
  const user = makeUser();
  trackRegister(user);
  setAccountState(user.id, 'rejected');
  trackShare(user.id, 'facility', false, '2026-12-04T00:00:00.000Z');
  trackGoal(user.id, 3000, '2026-12-04T00:00:00.000Z');
  trackProfile(user);
  assert.equal(getSyncData().outbox.length, 0);
});

test('登録を 拒まれた人は 送らない', () => {
  const user = makeUser();
  trackRegister(user);
  setAccountState(user.id, 'rejected');
  const before = getSyncData().outbox.length;
  trackSteps(user.id, '2026-12-04', 10);
  trackProfile(user);
  assert.equal(getSyncData().outbox.length, before);
});

test('adoptAccount：サーバーに ある この端末の分は 大きいほうで 引きつぎ、サーバーより 多い日だけ 送りなおす', () => {
  const user = makeUser();
  trackRegister(user);
  trackSteps(user.id, '2026-12-04', 300);
  ackSent(takeBatch(getSyncData().outbox, user.id));
  const token = newToken();
  adoptAccount(user.id, token, { '2026-12-04': 100, '2026-12-03': 700 });
  assert.equal(getAccount(user.id)?.token, token);
  assert.equal(getAccount(user.id)?.registered, true);
  assert.deepEqual(getSyncData().localDays[user.id], { '2026-12-04': 300, '2026-12-03': 700 });
  const items = takeBatch(getSyncData().outbox, user.id);
  assert.deepEqual(
    items.map((i) => i.body.type === 'day' && [i.body.date, i.body.steps]),
    [['2026-12-04', 300]],
  );
});

test('trackRegister：前から この端末に ある 歩数も この端末の分として 送る', () => {
  const user = makeUser({ days: { '2026-12-01': 1200, '2026-12-02': 0, '2026-12-03': 250_000 } });
  trackRegister(user, new Date('2026-12-04T00:00:00Z'));
  assert.deepEqual(getSyncData().localDays[user.id], { '2026-12-01': 1200, '2026-12-03': 100_000 });
  const days = takeBatch(getSyncData().outbox, user.id).map((i) => i.body.type === 'day' && [i.body.date, i.body.steps]);
  assert.deepEqual(days, [
    ['2026-12-01', 1200],
    ['2026-12-03', 100_000],
  ]);
});

test('adoptAccount：UUID でない ID は 受けつけない', () => {
  adoptAccount('s-yamada', newToken(), {});
  assert.equal(Object.keys(getSyncData().accounts).length, 0);
});

test('clearSyncData：すべて消し、端末の ID も つくりなおす', () => {
  const user = makeUser();
  trackRegister(user);
  trackSteps(user.id, '2026-12-04', 10);
  const before = getSyncData().deviceId;
  clearSyncData();
  assert.equal(Object.keys(getSyncData().accounts).length, 0);
  assert.equal(getSyncData().outbox.length, 0);
  assert.notEqual(getSyncData().deviceId, before);
  assert.ok(isUuid(getSyncData().deviceId));
});

// ---------- 目標歩数（管理者も 変えるので プロフィールとは 別に 送る） ----------

test('trackGoal：目標は プロフィールとは 別の 1件。あとから プロフィールを 変えても 目標の変更は 消えない', () => {
  const user = makeUser();
  trackRegister(user);
  markRegistered(user.id);
  ackSent(takeBatch(getSyncData().outbox, user.id));
  trackGoal(user.id, 6000, '2026-12-18T01:00:00.000Z');
  trackProfile({ ...user, dailyGoalSteps: 6000, textSize: 'large' });
  const items = takeBatch(getSyncData().outbox, user.id);
  assert.equal(items.length, 2);
  const goal = items.find((i) => i.body.type === 'goal')?.body;
  assert.deepEqual(goal, { type: 'goal', dailyGoalSteps: 6000, changedAt: '2026-12-18T01:00:00.000Z' });
  const profile = items.find((i) => i.body.type === 'profile')?.body;
  assert.ok(profile && profile.type === 'profile');
  assert.equal(profile.profile.textSize, 'large');
  assert.ok(!('dailyGoalSteps' in profile.profile));
});

test('hasPendingGoal：目標の変更を 送りきるまでは true（その間は サーバーの目標を 取りこまない）', () => {
  const user = makeUser();
  trackRegister(user);
  markRegistered(user.id);
  ackSent(takeBatch(getSyncData().outbox, user.id));
  assert.equal(hasPendingGoal(user.id), false);
  trackGoal(user.id, 6000, '2026-12-18T01:00:00.000Z');
  assert.equal(hasPendingGoal(user.id), true);
  ackSent(takeBatch(getSyncData().outbox, user.id));
  assert.equal(hasPendingGoal(user.id), false);
  // プロフィールだけの変更は 目標の変更では ない
  trackProfile({ ...user, nickname: 'はなちゃん' });
  assert.equal(hasPendingGoal(user.id), false);
});

test('trackGoal：サーバーに 送らない人（拒まれた・知らない人）は 積まない', () => {
  const user = makeUser();
  trackRegister(user);
  setAccountState(user.id, 'rejected');
  const before = getSyncData().outbox.length;
  trackGoal(user.id, 6000, '2026-12-18T01:00:00.000Z');
  trackGoal(newUuid(), 6000, '2026-12-18T01:00:00.000Z');
  assert.equal(getSyncData().outbox.length, before);
});

test('removeAccount：その人の 合言葉・送る変更・この端末の歩数だけを 消す（ほかの人と 端末の ID は 残す）', () => {
  const a = makeUser();
  const b = makeUser({ name: '佐藤 一郎' });
  trackRegister(a);
  trackRegister(b);
  trackSteps(a.id, '2026-12-20', 300);
  trackSteps(b.id, '2026-12-20', 500);
  trackProfile({ ...a, nickname: 'はなちゃん' });
  const deviceId = getSyncData().deviceId;

  removeAccount(a.id);

  const data = getSyncData();
  assert.equal(getAccount(a.id), null);
  assert.equal(a.id in data.localDays, false);
  assert.equal(data.outbox.some((x) => x.userId === a.id), false);
  assert.ok(getAccount(b.id));
  assert.deepEqual(data.localDays[b.id], { '2026-12-20': 500 });
  assert.ok(data.outbox.some((x) => x.userId === b.id));
  assert.equal(data.deviceId, deviceId);
  assert.equal(data.v, 1);
  // 消したあとは 追いかけない
  assert.equal(isTracked(a.id), false);
  trackSteps(a.id, '2026-12-20', 100);
  assert.equal(getSyncData().outbox.some((x) => x.userId === a.id), false);
});

test('removeAccount：知らない人を 消しても 何も かわらない', () => {
  const user = makeUser();
  trackRegister(user);
  const before = getSyncData();
  removeAccount(newUuid());
  assert.equal(getSyncData(), before);
});

test('setLeaving：ログアウトした しるしを つけても、残りは 送れるまま のこる。入りなおすと 外れる（C-03）', () => {
  const user = makeUser();
  trackRegister(user);
  markRegistered(user.id);
  trackSteps(user.id, '2026-12-20', 300);
  assert.equal(getAccount(user.id)?.leaving, false);
  const token = getAccount(user.id)?.token;

  setLeaving(user.id, true);
  assert.equal(getAccount(user.id)?.leaving, true);
  assert.equal(getAccount(user.id)?.token, token);
  assert.equal(isTracked(user.id), true);
  assert.ok(getSyncData().outbox.some((x) => x.userId === user.id));

  setLeaving(user.id, false);
  assert.equal(getAccount(user.id)?.leaving, false);
  setLeaving(user.id, true);
  adoptAccount(user.id, newToken(), {});
  assert.equal(getAccount(user.id)?.leaving, false);
});

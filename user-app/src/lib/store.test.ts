// 利用者の 記録を 置く所（store.ts）の テスト（npm test）。登録・ログイン・歩数・共有・目標・読みこみ・前の版からの 引っこし。
// node では サーバーに つながらない設定に なる（つながる ときの 動きは sync.test.ts）。
// 中の 作りが かわっても 残るように、呼んだ 結果と 読みこみなおした 結果だけを 調べる

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { canSeeUser } from './admin.ts';
import { canStartLap } from './game.ts';
import { readJson, removeKey, writeJson } from './storage.ts';
import * as store from './store.ts';
import { parsePulled, type LocalSide } from './syncMerge.ts';
import type { AdminAccount, AppUser, Profile } from './types.ts';

const at = (y: number, m: number, d: number, h = 0, min = 0, s = 0) => new Date(y, m - 1, d, h, min, s);
const NOW = at(2026, 12, 25, 10, 0);

const PROFILE: Profile = {
  name: '高田 みどり',
  birthday: { year: 1946, month: 2, day: 28 },
  letter: 'M',
  nickname: 'みどり',
  gender: 'female',
  heightCm: 150,
  weightKg: 48,
  dailyGoalSteps: 4000,
};

const register = (over: Partial<Profile> = {}, agreed = true, when = NOW) => store.registerAppUser({ ...PROFILE, ...over }, agreed, when);
const login = (over: Partial<{ name: string; birthday: Profile['birthday']; letter: string | null }> = {}, options?: { includeSamples?: boolean }) =>
  store.loginAppUser({ name: PROFILE.name, birthday: PROFILE.birthday, letter: PROFILE.letter, ...over }, options);
const user = (id: string): AppUser => {
  const found = store.findUser(id);
  assert.ok(found, `利用者が いない：${id}`);
  return found;
};
const registered = () => store.getStore().users.filter((u) => !u.sample);

/** アプリを 開きなおす（保存した ものから 読みなおした 別の store） */
let reloads = 0;
const reload = async () => (await import(`./store.ts?reload=${++reloads}`)) as typeof store;

beforeEach(() => {
  store.resetAll(NOW);
});

// ---------- 登録 ----------

test('登録：入れた 内容で 利用者が でき、その人で ログインした 状態に なる', () => {
  const u = register({ name: '  高田 みどり ', nickname: ' みどり　' });
  assert.equal(store.getStore().sessionUserId, u.id);
  assert.deepEqual(user(u.id), u);
  assert.equal(u.name, '高田 みどり');
  assert.equal(u.nickname, 'みどり');
  assert.deepEqual(u.birthday, PROFILE.birthday);
  assert.equal(u.letter, 'M');
  assert.equal(u.dailyGoalSteps, 4000);
  assert.equal(u.sample, false);
  assert.equal(u.textSize, 'normal');
  assert.deepEqual(u.days, {});
  assert.equal(u.game.totalSteps, 0);
  assert.equal(u.game.level, 1);
  assert.equal(u.registeredAt, NOW.toISOString());
  assert.equal(registered().length, 1);
});

test('登録：同意したか どうかが、施設と ケアマネの 両方に 日時つきで 残る（M-14）', () => {
  for (const agreed of [true, false]) {
    const u = register({}, agreed);
    assert.deepEqual(u.shares.facility, { agreed, changedAt: NOW.toISOString() });
    assert.deepEqual(u.shares.careManager, { agreed, changedAt: NOW.toISOString() });
  }
});

test('登録：1人ずつ ちがう ID に なる', () => {
  assert.notEqual(register().id, register().id);
});

// ---------- ログイン（M-02・N-13） ----------

test('ログイン：名前は 全角・半角と 空白の ちがいを 気にしない', () => {
  const u = register({ name: 'タカダ ミドリ' });
  for (const name of ['タカダ ミドリ', 'タカダミドリ', 'タカダ　ミドリ', ' ﾀｶﾀﾞ ﾐﾄﾞﾘ ']) {
    store.logoutAppUser();
    assert.equal(login({ name })?.id, u.id, name);
    assert.equal(store.getStore().sessionUserId, u.id);
  }
});

test('ログイン：名前・誕生日の 年・月・日 の どれか 1つでも ちがえば 入れず、ログインした人も かわらない', () => {
  register();
  store.logoutAppUser();
  const { year, month, day } = PROFILE.birthday;
  assert.equal(login({ name: '高田 みど' }), null);
  assert.equal(login({ birthday: { year: year + 1, month, day } }), null);
  assert.equal(login({ birthday: { year, month: month + 1, day } }), null);
  assert.equal(login({ birthday: { year, month, day: day - 1 } }), null);
  assert.equal(store.getStore().sessionUserId, null);
});

test('ログイン：文字を 決めた人は、同じ 文字でしか 入れない（文字なしでも 入れない）', () => {
  register();
  store.logoutAppUser();
  assert.equal(login({ letter: null }), null);
  assert.equal(login({ letter: 'N' }), null);
  assert.equal(login({ letter: '' }), null);
  assert.ok(login({ letter: 'M' }));
});

test('ログイン：文字を 決めていない人は、名前と 誕生日で 入れる', () => {
  const u = register({ letter: null });
  for (const letter of [null, 'A']) {
    store.logoutAppUser();
    assert.equal(login({ letter })?.id, u.id);
  }
});

test('ログイン：同じ人が 2回 登録していても 入れる', () => {
  const first = register();
  const second = register();
  store.logoutAppUser();
  assert.ok([first.id, second.id].includes(login()?.id ?? ''));
});

test('ログイン：サンプルの人は includeSamples: false なら 当てない', () => {
  const yamada = { name: '山田 花子', birthday: { year: 1947, month: 5, day: 3 }, letter: 'H' };
  assert.equal(store.loginAppUser(yamada, { includeSamples: false }), null);
  assert.equal(store.getStore().sessionUserId, null);
  assert.equal(store.loginAppUser(yamada)?.id, 's-yamada');
});

test('ログアウト：ログインだけ 外れて、記録は 残る', () => {
  const u = register();
  store.recordSteps(u.id, 500, NOW);
  store.logoutAppUser();
  assert.equal(store.getStore().sessionUserId, null);
  assert.equal(user(u.id).days['2026-12-25'], 500);
});

test('removeAppUser：その人の 記録だけ 消す。サンプルの人は 消さない', () => {
  const a = register({ name: '一人目' });
  const b = register({ name: '二人目' });
  store.removeAppUser(a.id);
  assert.equal(store.findUser(a.id), null);
  assert.ok(store.findUser(b.id));
  assert.equal(store.getStore().sessionUserId, b.id);
  store.removeAppUser(b.id);
  assert.equal(store.getStore().sessionUserId, null);
  store.removeAppUser('s-yamada');
  assert.ok(store.findUser('s-yamada'));
});

test('loginAs：いる人だけ。いない ID では 何も かわらない', () => {
  const u = register();
  store.loginAs('nobody');
  assert.equal(store.getStore().sessionUserId, u.id);
  store.loginAs('s-yamada');
  assert.equal(store.getStore().sessionUserId, 's-yamada');
  assert.equal(store.findUser(null), null);
  assert.equal(store.findUser(undefined), null);
});

// ---------- 歩数（M-03） ----------

test('歩数：その日の 記録に 足し、冒険が すすみ、最後に 受け取った日時が かわる', () => {
  const u = register();
  store.recordSteps(u.id, 100, at(2026, 12, 25, 10, 5));
  const updated = store.recordSteps(u.id, 250, at(2026, 12, 25, 10, 6));
  assert.equal(updated?.days['2026-12-25'], 350);
  assert.equal(user(u.id).days['2026-12-25'], 350);
  assert.equal(user(u.id).game.totalSteps, 350);
  assert.equal(user(u.id).lastSyncAt, at(2026, 12, 25, 10, 6).toISOString());
});

test('歩数：0時を またぐと 別の日の 記録に なる', () => {
  const u = register();
  store.recordSteps(u.id, 100, at(2026, 12, 31, 23, 59, 59));
  store.recordSteps(u.id, 200, at(2027, 1, 1, 0, 0, 0));
  assert.deepEqual(user(u.id).days, { '2026-12-31': 100, '2027-01-01': 200 });
  assert.equal(user(u.id).game.totalSteps, 300);
});

test('歩数：0歩と マイナスは 数えない。いない人は null', () => {
  const u = register();
  store.recordSteps(u.id, 100, NOW);
  const before = user(u.id);
  store.recordSteps(u.id, 0, at(2026, 12, 26));
  store.recordSteps(u.id, -50, at(2026, 12, 26));
  assert.deepEqual(user(u.id), before);
  assert.equal(store.recordSteps('nobody', 100, NOW), null);
});

test('冒険の成果：見おわると 消える。歩数と 経験値は 残る', () => {
  const u = register();
  store.recordSteps(u.id, 3000, NOW);
  assert.ok(user(u.id).game.pending);
  store.finishAdventure(u.id);
  assert.equal(user(u.id).game.pending, null);
  assert.equal(user(u.id).game.totalSteps, 3000);
});

test('次の 巡り：道の おわりまで 行った人だけ はじめられる', () => {
  const u = register();
  store.recordSteps(u.id, 100, NOW);
  store.startNextLap(u.id);
  assert.equal(user(u.id).game.lap, 1);
  store.recordSteps(u.id, 5_000_000, NOW);
  assert.ok(canStartLap(user(u.id).game));
  store.startNextLap(u.id);
  assert.equal(user(u.id).game.lap, 2);
  assert.equal(user(u.id).game.totalSteps, 5_000_100);
});

// ---------- 共有・目標・プロフィール ----------

test('共有：相手ごとに 見せる／やめるを かえられ、かえた日時が 残る（M-14）', () => {
  const u = register({}, true);
  const stopped = at(2026, 12, 26, 9, 0);
  store.setShare(u.id, 'careManager', false, stopped);
  assert.deepEqual(user(u.id).shares.careManager, { agreed: false, changedAt: stopped.toISOString() });
  assert.deepEqual(user(u.id).shares.facility, { agreed: true, changedAt: NOW.toISOString() });
  store.setShare(u.id, 'careManager', true, at(2026, 12, 27));
  assert.equal(user(u.id).shares.careManager.agreed, true);
});

test('共有：やめると すぐに 管理者から 見えなくなる（N-14）', () => {
  const sample = user('s-yamada');
  const staff: AdminAccount = { id: 'x', name: '職員', role: 'staff', organization: '施設', facilityId: sample.facilityId };
  const care: AdminAccount = { id: sample.careManagerId ?? '', name: '担当', role: 'careManager', organization: 'ケアマネ', facilityId: sample.facilityId };
  assert.ok(canSeeUser(staff, user('s-yamada')));
  assert.ok(canSeeUser(care, user('s-yamada')));
  store.setShare('s-yamada', 'facility', false, NOW);
  assert.equal(canSeeUser(staff, user('s-yamada')), false);
  assert.ok(canSeeUser(care, user('s-yamada')));
  store.setShare('s-yamada', 'careManager', false, NOW);
  assert.equal(canSeeUser(care, user('s-yamada')), false);
});

test('目標：歩数と かえた日時が 残る。サーバーから 取りこんだ 目標も 同じ（M-19）', () => {
  const u = register();
  const changed = at(2026, 12, 26, 12, 0);
  store.setGoal(u.id, 6500, changed);
  assert.equal(user(u.id).dailyGoalSteps, 6500);
  assert.equal(user(u.id).goalChangedAt, changed.toISOString());
  store.adoptServerGoal(u.id, 3000, '2026-12-27T00:00:00.000Z');
  assert.equal(user(u.id).dailyGoalSteps, 3000);
  assert.equal(user(u.id).goalChangedAt, '2026-12-27T00:00:00.000Z');
});

test('プロフィールと 文字の大きさ：かえた所だけ かわる', () => {
  const u = register();
  store.updateProfile(u.id, { nickname: 'みーちゃん', weightKg: 47 });
  store.setTextSize(u.id, 'xlarge');
  const now = user(u.id);
  assert.equal(now.nickname, 'みーちゃん');
  assert.equal(now.weightKg, 47);
  assert.equal(now.textSize, 'xlarge');
  assert.equal(now.name, u.name);
  assert.equal(now.heightCm, u.heightCm);
  assert.deepEqual(now.shares, u.shares);
});

test('最後に 受け取った日時：新しい ほうへだけ すすむ。こわれた 日時は 使わない（N-19）', () => {
  const u = register();
  const later = '2027-01-05T00:00:00.000Z';
  store.markReceived(u.id, later);
  assert.equal(user(u.id).lastSyncAt, later);
  store.markReceived(u.id, '2026-01-01T00:00:00.000Z');
  store.markReceived(u.id, 'こわれた 日時');
  store.markReceived('nobody', later);
  assert.equal(user(u.id).lastSyncAt, later);
});

// ---------- 画面への 知らせと 保存 ----------

test('subscribe：記録が かわると 知らせる。やめた あとは 知らせない', () => {
  const u = register();
  let count = 0;
  const unsubscribe = store.subscribe(() => count++);
  store.recordSteps(u.id, 10, NOW);
  assert.equal(count, 1);
  unsubscribe();
  store.recordSteps(u.id, 10, NOW);
  assert.equal(count, 1);
});

test('開きなおしても、ログインした人・歩数・共有・目標が 残る（M-02）', async () => {
  const u = register();
  store.recordSteps(u.id, 1234, NOW);
  store.setShare(u.id, 'facility', false, NOW);
  store.setGoal(u.id, 7000, NOW);
  const again = await reload();
  assert.equal(again.getStore().sessionUserId, u.id);
  const loaded = again.findUser(u.id);
  assert.equal(loaded?.days['2026-12-25'], 1234);
  assert.equal(loaded?.shares.facility.agreed, false);
  assert.equal(loaded?.dailyGoalSteps, 7000);
  assert.equal(loaded?.game.totalSteps, 1234);
});

test('読みこみ：形の こわれた 利用者は 捨て、いない人の ログインは 残さない', async () => {
  const u = register();
  const good = user(u.id);
  writeJson('hoho.v2', {
    version: 2,
    users: [good, null, 'x', { id: 'broken' }, { ...good, id: 'no-birthday', birthday: null }],
    sessionUserId: 'broken',
    adminSessionId: 5,
    sampleDay: null,
  });
  const again = await reload();
  assert.deepEqual(again.getStore().users.map((x) => x.id), [u.id]);
  assert.equal(again.getStore().sessionUserId, null);
  assert.equal(again.getStore().adminSessionId, null);
});

test('読みこみ：ゲームの 記録の 中身が こわれていても、人と 歩数は 消さない', async () => {
  const u = register();
  store.recordSteps(u.id, 800, NOW);
  const saved = user(u.id);
  writeJson('hoho.v2', { version: 2, users: [{ ...saved, game: { ...saved.game, level: 'こわれた' } }], sessionUserId: u.id });
  const again = await reload();
  const loaded = again.findUser(u.id);
  assert.equal(loaded?.days['2026-12-25'], 800);
  assert.equal(typeof loaded?.game.level, 'number');
  assert.equal(loaded?.game.totalSteps, 800);
});

// ---------- 前の 版（v1）からの 引っこし ----------

const V1_USER = {
  id: 'old-1',
  name: '前田 春子',
  birthday: { year: 1944, month: 4, day: 1 },
  letter: 'P',
  nickname: 'はる',
  gender: 'female',
  heightCm: 148,
  weightKg: 45,
  dailyGoalSteps: 3000,
  shareConsent: { agreed: true },
  registeredAt: '2026-10-01T01:00:00.000Z',
};

async function loadV1(users: unknown, session: unknown): Promise<typeof store> {
  removeKey('hoho.v2');
  writeJson('hoho.users', users);
  writeJson('hoho.session', session);
  return reload();
}

test('v1 から：同じ ID・同じ 内容で 引っこし、ログインも つづく', async () => {
  const again = await loadV1([V1_USER], 'old-1');
  assert.equal(again.getStore().sessionUserId, 'old-1');
  const u = again.findUser('old-1');
  assert.ok(u);
  assert.equal(u.name, '前田 春子');
  assert.deepEqual(u.birthday, V1_USER.birthday);
  assert.equal(u.letter, 'P');
  assert.equal(u.nickname, 'はる');
  assert.equal(u.heightCm, 148);
  assert.equal(u.weightKg, 45);
  assert.equal(u.dailyGoalSteps, 3000);
  assert.equal(u.registeredAt, V1_USER.registeredAt);
  assert.equal(u.shares.facility.agreed, true);
  assert.equal(u.shares.careManager.agreed, true);
  assert.equal(u.sample, false);
  again.logoutAppUser();
  assert.equal(again.loginAppUser({ name: '前田春子', birthday: V1_USER.birthday, letter: null }), null);
  assert.equal(again.loginAppUser({ name: '前田春子', birthday: V1_USER.birthday, letter: 'P' })?.id, 'old-1');
});

test('v1 から：同意して いなければ 見せない まま。足りない 項目は 仮の 値で うめる', async () => {
  const again = await loadV1([{ id: 'old-2', name: '後藤 秋男', birthday: { year: 1942, month: 9, day: 9 } }], 'nobody');
  const u = again.findUser('old-2');
  assert.ok(u);
  assert.equal(u.shares.facility.agreed, false);
  assert.equal(u.shares.careManager.agreed, false);
  assert.equal(u.nickname, '後藤 秋男');
  assert.equal(u.letter, null);
  assert.ok(u.heightCm > 0 && u.weightKg > 0 && u.dailyGoalSteps > 0);
  assert.equal(again.getStore().sessionUserId, null);
});

test('v1 から：こわれた 人は とばす。一覧で ない 値でも 開ける', async () => {
  const some = await loadV1([null, 3, { id: 'x' }, { id: 'y', name: 'n', birthday: {} }, V1_USER], null);
  assert.deepEqual(some.getStore().users.map((u) => u.id), ['old-1']);
  const none = await loadV1({ not: 'a list' }, null);
  assert.deepEqual(none.getStore().users, []);
});

test('v1 から：登録日時が こわれていても アプリは 開ける', async () => {
  for (const registeredAt of ['こわれた', '', null, undefined, 5e20]) {
    const again = await loadV1([{ ...V1_USER, registeredAt }], null);
    assert.equal(again.getStore().users.length, 1);
    assert.ok(!Number.isNaN(Date.parse(again.getStore().users[0].registeredAt)));
  }
});

// ---------- サーバーの 記録の 取りこみ ----------

const pulled = (over: Record<string, unknown> = {}) => {
  const p = parsePulled({
    userId: '11111111-2222-4333-8444-555555555555',
    registeredAt: '2026-11-01T00:00:00.000Z',
    profile: { ...PROFILE, birthday: '1946-02-28', textSize: 'large' },
    shares: { facility: { agreed: true, changedAt: '2026-11-01T00:00:00.000Z' } },
    game: null,
    days: [{ date: '2026-12-24', mine: 0, total: 900 }],
    lastReceivedAt: '2026-12-24T09:00:00.000Z',
    ...over,
  });
  assert.ok(p);
  return p;
};

const SIDE: LocalSide = { mine: {}, unsent: new Set(), asked: null, since: '2025-12-01' };

test('adoptServerUser：この端末に いない人を 加えて ログインする', () => {
  const u = store.adoptServerUser(pulled(), SIDE);
  assert.equal(store.getStore().sessionUserId, u.id);
  assert.deepEqual(u.birthday, PROFILE.birthday);
  assert.equal(u.nickname, 'みどり');
  assert.equal(u.textSize, 'large');
  assert.equal(u.days['2026-12-24'], 900);
  assert.equal(u.shares.facility.agreed, true);
  assert.equal(u.shares.careManager.agreed, false);
  assert.equal(registered().length, 1);
});

test('adoptServerUser：同じ人が いれば 1人の まま。歩数は 日ごとに 多い ほう', () => {
  store.adoptServerUser(pulled(), SIDE);
  const id = pulled().userId;
  store.recordSteps(id, 2000, NOW);
  store.adoptServerUser(pulled({ days: [{ date: '2026-12-25', mine: 0, total: 500 }, { date: '2026-12-24', mine: 0, total: 1500 }] }), SIDE);
  assert.equal(registered().length, 1);
  assert.equal(user(id).days['2026-12-25'], 2000);
  assert.equal(user(id).days['2026-12-24'], 1500);
});

test('mergeServerUser：この端末に いる人だけに 合わせる。ログインしている人は かわらない', () => {
  const me = register();
  assert.equal(store.mergeServerUser(pulled(), SIDE), null);
  assert.equal(registered().length, 1);
  store.adoptServerUser(pulled(), SIDE);
  store.loginAs(me.id);
  const merged = store.mergeServerUser(pulled({ days: [{ date: '2026-12-24', mine: 0, total: 1500 }] }), SIDE);
  assert.equal(merged?.days['2026-12-24'], 1500);
  assert.equal(merged?.game.totalSteps, 1500);
  assert.equal(store.getStore().sessionUserId, me.id);
});

// ---------- サンプル・管理者・はじめの 状態 ----------

test('ensureSampleData：同じ日は 何も せず、次の日に 作りなおす。登録した人と ログイン中の サンプルの人は 残る', () => {
  const u = register();
  store.loginAs('s-yamada');
  store.recordSteps('s-yamada', 111, NOW);
  const walked = user('s-yamada').days['2026-12-25'];
  store.ensureSampleData(at(2026, 12, 25, 23, 59));
  assert.equal(user('s-yamada').days['2026-12-25'], walked);
  assert.equal(user('s-kato').days['2026-12-26'], undefined);

  store.ensureSampleData(at(2026, 12, 26, 8, 0));
  assert.equal(user('s-yamada').days['2026-12-25'], walked);
  assert.equal(typeof user('s-kato').days['2026-12-26'], 'number');
  assert.ok(store.findUser(u.id));
  assert.equal(store.getStore().users.filter((x) => x.sample).length, 12);
});

test('fillSampleHistory：前の 29日分を 足す。ある 記録は 上書きしない', () => {
  const u = register();
  store.recordSteps(u.id, 100, NOW);
  store.recordSteps(u.id, 7, at(2026, 12, 20, 9));
  store.fillSampleHistory(u.id, NOW);
  assert.equal(Object.keys(user(u.id).days).length, 30);
  assert.equal(user(u.id).days['2026-12-25'], 100);
  assert.equal(user(u.id).days['2026-12-20'], 7);
});

test('管理者の ログインは 保存され、null で 外れる', async () => {
  store.setAdminSession('cm-sato-0412');
  assert.equal((await reload()).getStore().adminSessionId, 'cm-sato-0412');
  store.setAdminSession(null);
  assert.equal(store.getStore().adminSessionId, null);
});

test('resetAll：サンプル12人だけに もどる。前の版の 記録も 戻ってこない', async () => {
  register();
  store.setAdminSession('cm-sato-0412');
  writeJson('hoho.users', [V1_USER]);
  writeJson('hoho.session', 'old-1');
  store.resetAll(NOW);
  const state = store.getStore();
  assert.equal(state.users.length, 12);
  assert.ok(state.users.every((u) => u.sample));
  assert.equal(state.sessionUserId, null);
  assert.equal(state.adminSessionId, null);
  assert.equal(readJson('hoho.users', null), null);
  removeKey('hoho.v2');
  assert.deepEqual((await reload()).getStore().users, []);
});

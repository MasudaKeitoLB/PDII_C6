// サーバーとの やりとり（sync.ts）の テスト（npm test）。本物の 通信は しない。
// fetch は 中に 持つ にせサーバーに、window・document・時計は にせものに 差しかえて、終わったら もどす。
// 中の 作りが かわっても 残るように、「サーバーに 何が 届いたか」「端末に 何が 残ったか」を 調べる

import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, mock, test } from 'node:test';
import { serverConfig } from './serverConfig.ts';
import type { Profile } from './types.ts';

// ---------- にせの ブラウザ ----------

function fakeTarget() {
  const listeners = new Map<string, Array<(e: { type: string }) => void>>();
  return {
    addEventListener(type: string, fn: (e: { type: string }) => void) {
      listeners.set(type, [...(listeners.get(type) ?? []), fn]);
    },
    removeEventListener(type: string, fn: (e: { type: string }) => void) {
      listeners.set(type, (listeners.get(type) ?? []).filter((x) => x !== fn));
    },
    emit(type: string) {
      for (const fn of listeners.get(type) ?? []) fn({ type });
    },
  };
}

const saved = new Map(['window', 'document', 'fetch'].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
const savedConfig = { ...serverConfig };
const setGlobal = (key: string, value: unknown) => Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });

const storageMap = new Map<string, string>();
const localStorage = {
  getItem: (k: string) => storageMap.get(k) ?? null,
  setItem: (k: string, v: string) => void storageMap.set(k, v),
  removeItem: (k: string) => void storageMap.delete(k),
};

function newBrowser() {
  const win = {
    ...fakeTarget(),
    localStorage,
    // 呼ばれた ときの setTimeout を 使う（テストごとの にせの 時計に つながる）
    setTimeout: (fn: () => void, ms: number) => globalThis.setTimeout(fn, ms),
    clearTimeout: (id: ReturnType<typeof setTimeout>) => globalThis.clearTimeout(id),
    setInterval: (fn: () => void, ms: number) => globalThis.setInterval(fn, ms),
  };
  const doc = { ...fakeTarget(), visibilityState: 'visible' };
  setGlobal('window', win);
  setGlobal('document', doc);
  return { win, doc };
}

/** 接続の値を 入れる（node では もともと off） */
function connect() {
  Object.assign(serverConfig, { status: 'on', url: 'https://hoho.example.invalid', headers: { apikey: 'test-key' } });
}
function disconnect() {
  Object.assign(serverConfig, { status: 'off' });
}

// store は 呼ぶ たびに 接続の値を 見る。読みこむ 前に にせの ブラウザを 用意する
newBrowser();
connect();
const store = await import('./store.ts');
const { onQueued } = await import('./syncQueue.ts');

// ---------- にせの サーバー ----------

type Args = Record<string, any>;

interface ServerUser {
  userId: string;
  registeredAt: string;
  profile: Args;
  shares: Args;
  game: Args | null;
  goalChangedAt: string | null;
  profileChangedAt: string;
  /** この端末から 届いた 日ごとの歩数 */
  mine: Record<string, number>;
  /** ほかの 端末で 歩いた分 */
  others: Record<string, number>;
}

class FakeServer {
  users = new Map<string, ServerUser>();
  tokens = new Map<string, string>();
  calls: { name: string; args: Args; keepalive: boolean; at: number }[] = [];
  /** 通信できない */
  down = false;
  /** この 名前の 呼び出しは 500 を 返す */
  failing = new Set<string>();
  /** この 名前の 呼び出しは 決まった 返事を する */
  replies: Record<string, unknown> = {};
  /** 呼び出しを 受けた ときに 1回だけ する こと */
  once: Record<string, () => void> = {};
  /** 返事を 止める */
  holding = false;
  private held: (() => void)[] = [];
  inFlight = 0;
  maxInFlight = 0;

  release() {
    this.holding = false;
    this.held.splice(0).forEach((go) => go());
  }

  fetch = async (url: string, init: { body: string; keepalive?: boolean }) => {
    const name = String(url).split('/rpc/')[1];
    const args = JSON.parse(init.body) as Args;
    this.calls.push({ name, args, keepalive: init.keepalive === true, at: Date.now() });
    if (this.down) throw new TypeError('fetch failed');
    if (this.failing.has(name)) return { ok: false, status: 500, json: async () => ({}) };
    this.inFlight++;
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    const hook = this.once[name];
    delete this.once[name];
    hook?.();
    if (this.holding) await new Promise<void>((resolve) => this.held.push(resolve));
    this.inFlight--;
    const data = name in this.replies ? this.replies[name] : this.handle(name, args);
    return { ok: true, status: 200, json: async () => data };
  };

  private payload(u: ServerUser) {
    const dates = [...new Set([...Object.keys(u.mine), ...Object.keys(u.others)])];
    return {
      userId: u.userId,
      registeredAt: u.registeredAt,
      profile: u.profile,
      facilityId: 'temari-01',
      careManagerId: null,
      shares: u.shares,
      game: u.game,
      goalChangedAt: u.goalChangedAt,
      profileChangedAt: u.profileChangedAt,
      days: dates.map((date) => ({ date, mine: u.mine[date] ?? 0, total: (u.mine[date] ?? 0) + (u.others[date] ?? 0) })),
      lastReceivedAt: RECEIVED,
    };
  }

  private handle(name: string, args: Args): Args {
    if (name === 'hoho_register_user') {
      if (!this.users.has(args.p_user_id)) {
        this.users.set(args.p_user_id, {
          userId: args.p_user_id,
          registeredAt: args.p_registered_at,
          profile: { ...args.p_profile },
          shares: { ...args.p_shares },
          game: args.p_game,
          goalChangedAt: null,
          profileChangedAt: args.p_registered_at,
          mine: {},
          others: {},
        });
      }
      this.tokens.set(args.p_token, args.p_user_id);
      return { status: 'ok', received_at: RECEIVED };
    }
    if (name === 'hoho_login_user') {
      const key = (n: string) => n.normalize('NFKC').replace(/\s+/g, '');
      const u = [...this.users.values()].find(
        (x) => key(x.profile.name) === key(args.p_name) && x.profile.birthday === args.p_birthday && (x.profile.letter ?? null) === (args.p_letter ?? null),
      );
      if (!u) return { status: 'no' };
      this.tokens.set(args.p_token, u.userId);
      return { status: 'ok', user: this.payload(u) };
    }
    const userId = this.tokens.get(args.p_token);
    const u = userId ? this.users.get(userId) : undefined;
    if (name === 'hoho_revoke_token') {
      this.tokens.delete(args.p_token);
      return { status: 'ok' };
    }
    if (!u) return { status: 'invalid_token' };
    if (name === 'hoho_push_changes') {
      for (const c of args.p_changes as Args[]) {
        if (c.type === 'day') u.mine[c.date] = Math.max(u.mine[c.date] ?? 0, c.steps);
        if (c.type === 'share') {
          // 新しい ほうを 残す。同じ 時刻なら「見せない」ほう
          const had = u.shares[c.target];
          const diff = Date.parse(c.changedAt) - Date.parse(had?.changedAt ?? 0);
          if (!had || diff > 0 || (diff === 0 && !c.agreed)) u.shares[c.target] = { agreed: c.agreed, changedAt: c.changedAt };
        }
        if (c.type === 'profile' && Date.parse(c.changedAt) >= Date.parse(u.profileChangedAt)) {
          Object.assign(u.profile, c.profile);
          u.profileChangedAt = c.changedAt;
        }
        if (c.type === 'game' && c.game.totalSteps >= (u.game?.totalSteps ?? 0)) u.game = c.game;
        if (c.type === 'goal' && (u.goalChangedAt === null || Date.parse(c.changedAt) > Date.parse(u.goalChangedAt))) {
          u.profile.dailyGoalSteps = c.dailyGoalSteps;
          u.goalChangedAt = c.changedAt;
        }
      }
      return { status: 'ok', received_at: RECEIVED, skipped: 0 };
    }
    if (name === 'hoho_pull_goal') return { status: 'ok', dailyGoalSteps: u.profile.dailyGoalSteps, goalChangedAt: u.goalChangedAt };
    if (name === 'hoho_pull_user') return { status: 'ok', user: this.payload(u) };
    return { status: 'ok' };
  }

  /** 別の端末で 登録してあった 人 */
  seed(over: Partial<ServerUser> = {}): ServerUser {
    const u: ServerUser = {
      userId: '11111111-2222-4333-8444-555555555555',
      registeredAt: '2026-11-01T00:00:00.000Z',
      profile: { ...PROFILE, birthday: '1946-02-28', textSize: 'normal' },
      shares: { facility: { agreed: true, changedAt: '2026-11-01T00:00:00.000Z' } },
      game: null,
      goalChangedAt: null,
      profileChangedAt: '2026-11-01T00:00:00.000Z',
      mine: {},
      others: {},
      ...over,
    };
    this.users.set(u.userId, u);
    return u;
  }

  count(name: string) {
    return this.calls.filter((c) => c.name === name).length;
  }
}

// ---------- 準備 ----------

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
const CREDENTIALS = { name: PROFILE.name, birthday: PROFILE.birthday, letter: PROFILE.letter };
const START = new Date(2026, 11, 25, 10, 0, 0).getTime();
const TODAY = '2026-12-25';
/** サーバーが 受け取った 日時（どの 時間帯でも、端末の 時計より すこし あと） */
const RECEIVED = new Date(START + 5000).toISOString();

let server: FakeServer;
let browser: ReturnType<typeof newBrowser>;
let sync: typeof import('./sync.ts');
let cases = 0;

beforeEach(async () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: START });
  connect();
  server = new FakeServer();
  setGlobal('fetch', server.fetch);
  browser = newBrowser();
  onQueued(null);
  store.resetAll();
  // 前の テストの 待ち時間などを 持ちこさないように、1つ ずつ 読みなおす
  sync = (await import(`./sync.ts?case=${++cases}`)) as typeof import('./sync.ts');
});

afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
});

after(() => {
  onQueued(null);
  for (const [key, descriptor] of saved) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete (globalThis as Record<string, unknown>)[key];
  }
  for (const key of Object.keys(serverConfig)) delete (serverConfig as Record<string, unknown>)[key];
  Object.assign(serverConfig, savedConfig);
});

/** 返事を 待つ 処理を 最後まで すすめる */
const settle = async () => {
  for (let i = 0; i < 50; i++) await new Promise<void>((resolve) => setImmediate(resolve));
};
/** にせの 時計を 1秒ずつ すすめる */
const advance = async (ms: number) => {
  for (let t = 0; t < ms; t += 1000) {
    mock.timers.tick(Math.min(1000, ms - t));
    await settle();
  }
};

const register = (over: Partial<Profile> = {}) => store.registerAppUser({ ...PROFILE, ...over }, true);
/** 登録して サーバーに 届いた 人 */
async function connected(over: Partial<Profile> = {}) {
  const user = register(over);
  await sync.flush();
  assert.ok(server.users.has(user.id), '登録が 届いていない');
  return user;
}
const onServer = (id: string) => {
  const u = server.users.get(id);
  assert.ok(u, 'サーバーに いない');
  return u;
};
const local = (id: string) => {
  const u = store.findUser(id);
  assert.ok(u, '端末に いない');
  return u;
};

// ---------- 送る ----------

test('サーバーが 受けとらなかった 変更が あれば しるしを つけ、すぐ サーバーの 記録に そろえる（M-05）', async () => {
  const { getAccount } = await import('./syncQueue.ts');
  const user = await connected();
  const warn = mock.method(console, 'warn', () => {});
  const warning = () => getAccount(user.id)?.lastSyncWarning;
  // 「見せるのを やめる」だけが 通らず、記録も まだ 取りに行けない
  server.replies.hoho_push_changes = { status: 'ok', received_at: RECEIVED, skipped: 1, skippedIndexes: [0], skippedTypes: ['share'] };
  server.failing.add('hoho_pull_user').add('hoho_pull_goal');
  store.setShare(user.id, 'facility', false);
  await sync.flush();
  assert.equal(server.count('hoho_push_changes'), 1);
  assert.equal(warn.mock.callCount(), 1);
  assert.equal(typeof warning(), 'string');
  // 取りに行けたら、画面は サーバーと 同じ「見せている」に もどる（見せていない と 思いこませない）
  delete server.replies.hoho_push_changes;
  server.failing.clear();
  await sync.flush();
  assert.equal(server.count('hoho_push_changes'), 1);
  assert.equal(warning(), null);
  assert.equal(local(user.id).shares.facility.agreed, true);
  // もう一度 やめると 届く
  store.setShare(user.id, 'facility', false);
  await sync.flush();
  assert.equal(onServer(user.id).shares.facility.agreed, false);
  assert.equal(local(user.id).shares.facility.agreed, false);
});

test('通信に 失敗した ときは、送る変更を 消さない（M-05）', async () => {
  const user = await connected();
  server.down = true;
  store.recordSteps(user.id, 300);
  store.setShare(user.id, 'facility', false);
  await sync.flush();
  server.down = false;
  server.failing.add('hoho_push_changes');
  await sync.flush();
  server.failing.clear();
  await sync.flush();
  assert.equal(onServer(user.id).mine[TODAY], 300);
  assert.equal(onServer(user.id).shares.facility.agreed, false);
});

test('接続の値が ないときは 何も 送らない', async () => {
  disconnect();
  const user = register();
  store.recordSteps(user.id, 100);
  sync.startSync();
  sync.sendOnHide();
  await sync.flush();
  await advance(120_000);
  assert.equal(server.calls.length, 0);
});

test('登録して 歩くと、サーバーに 同じ 内容が 届き、受け取った日時が 端末に 入る', async () => {
  const user = await connected();
  assert.equal(onServer(user.id).profile.name, '高田 みどり');
  assert.equal(onServer(user.id).profile.birthday, '1946-02-28');
  assert.equal(onServer(user.id).shares.facility.agreed, true);
  assert.equal(local(user.id).lastSyncAt, RECEIVED);

  store.recordSteps(user.id, 100);
  store.recordSteps(user.id, 200);
  store.setShare(user.id, 'careManager', false);
  store.setGoal(user.id, 6000);
  store.updateProfile(user.id, { nickname: 'みーちゃん' });
  await sync.flush();
  const u = onServer(user.id);
  assert.equal(u.mine[TODAY], 300);
  assert.equal(u.shares.careManager.agreed, false);
  assert.equal(u.profile.dailyGoalSteps, 6000);
  assert.equal(u.profile.nickname, 'みーちゃん');
  assert.equal(u.game?.totalSteps, 300);
});

test('送れた 分は、もう 一度 送らない', async () => {
  const user = await connected();
  store.recordSteps(user.id, 100);
  await sync.flush();
  const pushes = server.count('hoho_push_changes');
  await sync.flush();
  await sync.flush();
  assert.equal(server.count('hoho_push_changes'), pushes);
  assert.equal(server.count('hoho_register_user'), 1);
});

test('サンプルの人の 記録は 送らない', async () => {
  store.loginAs('s-yamada');
  store.recordSteps('s-yamada', 100);
  store.setShare('s-yamada', 'facility', false);
  store.setGoal('s-yamada', 6000);
  await sync.flush();
  assert.equal(server.calls.length, 0);
});

test('通信できない 間の 登録と 歩数は、つながった ときに 届く（N-19）', async () => {
  server.down = true;
  const user = register();
  store.recordSteps(user.id, 400);
  await sync.flush();
  store.recordSteps(user.id, 100);
  await sync.flush();
  assert.equal(server.users.size, 0);
  assert.equal(local(user.id).days[TODAY], 500);

  server.down = false;
  await sync.flush();
  assert.equal(onServer(user.id).mine[TODAY], 500);
});

test('サーバーの エラー（500）でも なくならず、直ったら 届く', async () => {
  const user = await connected();
  server.failing.add('hoho_push_changes');
  store.recordSteps(user.id, 250);
  await sync.flush();
  assert.equal(onServer(user.id).mine[TODAY], undefined);
  server.failing.clear();
  await sync.flush();
  assert.equal(onServer(user.id).mine[TODAY], 250);
});

test('登録を 断られた 人は、端末の 中で そのまま 使える。くり返し 送らない', async () => {
  server.replies.hoho_register_user = { status: 'already_exists' };
  const user = register();
  await sync.flush();
  store.recordSteps(user.id, 100);
  store.setShare(user.id, 'facility', false);
  await sync.flush();
  await sync.flush();
  assert.equal(server.count('hoho_register_user'), 1);
  assert.equal(server.count('hoho_push_changes'), 0);
  assert.equal(local(user.id).days[TODAY], 100);
});

test('たくさん たまっていても、200件までに 分けて すべて 届く', async () => {
  const user = register();
  for (let i = 0; i < 450; i++) store.recordSteps(user.id, 10, new Date(2025, 0, 1 + i, 12));
  await sync.flush();
  const sizes = server.calls.filter((c) => c.name === 'hoho_push_changes').map((c) => c.args.p_changes.length as number);
  assert.ok(sizes.length >= 3 && sizes.every((n) => n <= 200), `分け方：${sizes}`);
  assert.equal(Object.keys(onServer(user.id).mine).length, 450);
});

test('送っている 間に 歩いた 分も、なくならずに 届く', async () => {
  const a = register({ name: '一人目' });
  const b = register({ name: '二人目' });
  sync.startSync();
  await advance(1000);
  store.recordSteps(a.id, 100);
  store.recordSteps(b.id, 100);
  server.once.hoho_push_changes = () => {
    store.recordSteps(a.id, 50);
    store.recordSteps(b.id, 50);
  };
  await advance(30_000);
  assert.equal(onServer(a.id).mine[TODAY], 150);
  assert.equal(onServer(b.id).mine[TODAY], 150);
});

test('同時に 呼んでも、通信は 1つずつ', async () => {
  const user = register();
  server.holding = true;
  const first = sync.flush();
  const second = sync.flush();
  await settle();
  store.recordSteps(user.id, 100);
  const third = sync.flush();
  await settle();
  assert.equal(server.calls.length, 1);
  server.release();
  await Promise.all([first, second, third]);
  await advance(2000);
  assert.equal(server.maxInFlight, 1);
  assert.equal(onServer(user.id).mine[TODAY], 100);
});

test('画面が かくれる ときは、ページが 閉じても 届く 形（keepalive）で 送る', async () => {
  const user = register();
  sync.sendOnHide();
  await settle();
  assert.ok(server.users.has(user.id));
  store.recordSteps(user.id, 300);
  sync.sendOnHide();
  await settle();
  assert.equal(onServer(user.id).mine[TODAY], 300);
  assert.ok(server.calls.every((c) => c.keepalive));
  // 届いた 分は、次に 送るときには 入らない
  await sync.flush();
  assert.equal(server.count('hoho_push_changes'), 1);
});

// ---------- いつ 送るか ----------

test('登録は すぐ、歩数は 10秒ほど あとに まとめて 送る', async () => {
  sync.startSync();
  await advance(1000);
  const user = register();
  await advance(1000);
  assert.ok(server.users.has(user.id), '登録が すぐに 届いていない');

  store.recordSteps(user.id, 100);
  await advance(5000);
  store.recordSteps(user.id, 100);
  await advance(4000);
  assert.equal(server.count('hoho_push_changes'), 0);
  await advance(3000);
  assert.equal(server.count('hoho_push_changes'), 1);
  assert.equal(onServer(user.id).mine[TODAY], 200);
});

test('失敗したら 2秒から 2倍ずつ、最大5分 あけて やりなおす。つながったら すぐ 送る', async () => {
  mock.method(Math, 'random', () => 0.5); // 待ち時間の ゆらぎを なくす
  server.down = true;
  sync.startSync();
  const user = register();
  await advance(1_200_000);
  // 1回の やりなおしで いくつか 呼んでも、時刻で 1回と 数える
  const times = [...new Set(server.calls.map((c) => c.at))];
  const gaps = times.slice(1).map((t, i) => (t - times[i]) / 1000);
  // 1回目の 失敗の 時刻は にせの 時計の きざみで 1秒 ずれる ことが ある
  assert.ok(gaps[0] >= 2 && gaps[0] <= 3, `はじめの 待ち時間：${gaps[0]}`);
  assert.deepEqual(gaps.slice(1, 10), [4, 8, 16, 32, 64, 128, 256, 300, 300]);

  server.down = false;
  browser.win.emit('online');
  await advance(1000);
  assert.ok(server.users.has(user.id), 'ネットが もどっても すぐに 送っていない');

  // 成功した あとの 失敗は、また 短い 間から
  const before = server.calls.length;
  server.down = true;
  store.recordSteps(user.id, 100);
  await advance(16_000);
  const retries = [...new Set(server.calls.slice(before).map((c) => c.at))];
  assert.ok(retries.length >= 2);
  assert.ok((retries[1] - retries[0]) / 1000 <= 3, `待ち時間が もどっていない：${retries}`);
});

// ---------- 目標（管理者が かえる・M-19） ----------

test('管理者が かえた 目標は、ときどき 取りに 行って 端末に 入る', async () => {
  sync.startSync();
  const user = register();
  await advance(2000);
  const u = onServer(user.id);
  u.profile.dailyGoalSteps = 3000;
  u.goalChangedAt = new Date(Date.now() + 1000).toISOString();
  await advance(62_000);
  assert.equal(local(user.id).dailyGoalSteps, 3000);
});

test('画面に もどった ときも、目標を 取りに 行く', async () => {
  sync.startSync();
  const user = register();
  await advance(2000);
  const u = onServer(user.id);
  u.profile.dailyGoalSteps = 3500;
  u.goalChangedAt = new Date(Date.now() + 1000).toISOString();
  browser.doc.emit('visibilitychange');
  await advance(2000);
  assert.equal(local(user.id).dailyGoalSteps, 3500);
});

test('本人が あとで かえた 目標は、サーバーの 古い 目標に もどらず、送られる', async () => {
  sync.startSync();
  const user = register();
  await advance(2000);
  const u = onServer(user.id);
  u.profile.dailyGoalSteps = 3000;
  u.goalChangedAt = new Date(Date.now()).toISOString();
  server.failing.add('hoho_push_changes');
  await advance(1000);
  store.setGoal(user.id, 6000);
  browser.win.emit('online');
  await advance(2000);
  assert.equal(local(user.id).dailyGoalSteps, 6000);

  server.failing.clear();
  browser.win.emit('online');
  await advance(2000);
  assert.equal(onServer(user.id).profile.dailyGoalSteps, 6000);
  assert.equal(local(user.id).dailyGoalSteps, 6000);
});

test('目標を 取りに 行っている 間に 本人が かえた 目標は、返事で 上書きしない', async () => {
  sync.startSync();
  const user = register();
  await advance(2000);
  const u = onServer(user.id);
  u.profile.dailyGoalSteps = 3000;
  u.goalChangedAt = new Date(Date.now() + 3_600_000).toISOString(); // 管理者の 変更の ほうが 新しい 日時
  const change = () => store.setGoal(user.id, 6000);
  // どちらの 取りかたでも、返事が 来る 前に 本人が かえる
  server.once.hoho_pull_goal = change;
  server.once.hoho_pull_user = change;
  browser.win.emit('online');
  await advance(2000);
  assert.equal(local(user.id).dailyGoalSteps, 6000);

  // 送ったあとは サーバーが あとのほうを 決め、端末と そろう
  await advance(70_000);
  assert.equal(local(user.id).dailyGoalSteps, onServer(user.id).profile.dailyGoalSteps);
});

// ---------- 合言葉が 使えなくなった とき ----------

/** サーバーが 合言葉を 忘れて、端末が それを 知った 状態 */
async function tokenLost() {
  const user = await connected();
  store.recordSteps(user.id, 100);
  await sync.flush();
  server.tokens.clear();
  store.recordSteps(user.id, 20);
  await sync.flush();
  return user;
}

test('合言葉を 知らないと 言われたら 送るのを やめ、記録は 端末に 残す。入りなおすと まとめて 届く', async () => {
  const user = await tokenLost();
  const sent = server.calls.length;
  store.recordSteps(user.id, 30);
  await sync.flush();
  assert.equal(server.calls.length, sent);
  assert.equal(local(user.id).days[TODAY], 150);

  await sync.reconnectAfterLocalLogin(local(user.id), CREDENTIALS);
  await sync.flush();
  assert.equal(onServer(user.id).mine[TODAY], 150);
  assert.equal(local(user.id).days[TODAY], 150);
});

test('合言葉が 使えない 間に「見せるのを やめた」ことは、入りなおした あとで サーバーに 届く（N-14）', async () => {
  const user = await tokenLost();
  await advance(1000);
  store.setShare(user.id, 'facility', false);
  await sync.reconnectAfterLocalLogin(local(user.id), CREDENTIALS);
  await sync.flush();
  assert.equal(local(user.id).shares.facility.agreed, false);
  assert.equal(onServer(user.id).shares.facility.agreed, false);
});

test('合言葉が 使えない 間に かえた 目標と プロフィールと 文字の大きさは、入りなおした あとで サーバーに 届く', async () => {
  const user = await tokenLost();
  await advance(1000);
  store.setGoal(user.id, 6000);
  store.updateProfile(user.id, { nickname: 'みーちゃん' });
  store.setTextSize(user.id, 'xlarge');
  await sync.reconnectAfterLocalLogin(local(user.id), CREDENTIALS);
  await sync.flush();
  assert.equal(onServer(user.id).profile.dailyGoalSteps, 6000);
  assert.equal(onServer(user.id).profile.nickname, 'みーちゃん');
  assert.equal(onServer(user.id).profile.textSize, 'xlarge');
});

test('合言葉が 使えない 間に 変えたことは、別の端末で そのあとに 変えたことを 上書きしない', async () => {
  const user = await tokenLost();
  await advance(1000);
  store.setShare(user.id, 'facility', false);
  store.setGoal(user.id, 6000);
  store.updateProfile(user.id, { nickname: 'みーちゃん' });
  await advance(60_000);
  const later = new Date().toISOString();
  const u = onServer(user.id);
  u.shares.facility = { agreed: true, changedAt: later };
  Object.assign(u.profile, { dailyGoalSteps: 3000, nickname: 'たかちゃん' });
  Object.assign(u, { goalChangedAt: later, profileChangedAt: later });
  await advance(1000);
  await sync.reconnectAfterLocalLogin(local(user.id), CREDENTIALS);
  await sync.flush();
  assert.equal(u.shares.facility.agreed, true);
  assert.equal(u.profile.dailyGoalSteps, 3000);
  assert.equal(u.profile.nickname, 'たかちゃん');
});

// ---------- サーバーで ログイン ----------

test('ログイン：別の端末で 登録した 人の 記録を 取りこみ、そのあとの 歩数も 送る', async () => {
  const seeded = server.seed({ others: { [TODAY]: 900, '2026-12-24': 3000 } });
  assert.deepEqual(await sync.loginOnServer(CREDENTIALS), { status: 'ok' });
  assert.equal(store.getStore().sessionUserId, seeded.userId);
  assert.equal(local(seeded.userId).nickname, 'みどり');
  assert.equal(local(seeded.userId).days[TODAY], 900);
  assert.equal(local(seeded.userId).days['2026-12-24'], 3000);

  store.recordSteps(seeded.userId, 100);
  await sync.flush();
  // この端末の分だけを 送る（ほかの端末の分を 二重に 数えさせない）
  assert.equal(onServer(seeded.userId).mine[TODAY], 100);
});

test('ログイン：合わなければ mismatch。端末には 何も 増えない', async () => {
  server.seed();
  assert.deepEqual(await sync.loginOnServer({ ...CREDENTIALS, letter: 'Z' }), { status: 'mismatch' });
  assert.equal(store.getStore().sessionUserId, null);
  assert.ok(store.getStore().users.every((u) => u.sample));
});

test('ログイン：まちがいが つづくと 待つ 秒数が 返る', async () => {
  server.replies.hoho_login_user = { status: 'wait', seconds: 75 };
  assert.deepEqual(await sync.loginOnServer(CREDENTIALS), { status: 'wait', seconds: 75 });
  server.replies.hoho_login_user = { status: 'wait' };
  assert.deepEqual(await sync.loginOnServer(CREDENTIALS), { status: 'wait', seconds: 60 });
});

test('ログイン：通信できない・サーバーの エラー・こわれた 返事は offline。端末には 何も 増えない', async () => {
  server.down = true;
  assert.deepEqual(await sync.loginOnServer(CREDENTIALS), { status: 'offline' });
  server.down = false;
  server.failing.add('hoho_login_user');
  assert.deepEqual(await sync.loginOnServer(CREDENTIALS), { status: 'offline' });
  server.failing.clear();
  server.replies.hoho_login_user = { status: 'ok', user: { userId: 'x' } };
  assert.deepEqual(await sync.loginOnServer(CREDENTIALS), { status: 'offline' });
  assert.equal(store.getStore().sessionUserId, null);
  assert.ok(store.getStore().users.every((u) => u.sample));
});

test('つなぎなおし：サンプルの人・すでに つながっている人は 何も しない', async () => {
  const sample = local('s-yamada');
  await sync.reconnectAfterLocalLogin(sample, { name: sample.name, birthday: sample.birthday, letter: sample.letter });
  assert.equal(server.calls.length, 0);
  const user = await connected();
  await sync.reconnectAfterLocalLogin(local(user.id), CREDENTIALS);
  assert.equal(server.count('hoho_login_user'), 0);
  assert.equal(server.count('hoho_register_user'), 1);
});

test('つなぎなおし：つながらない 設定の ときに 登録した 人は、いま 登録して それまでの 歩数も 送る', async () => {
  disconnect();
  const user = register();
  store.recordSteps(user.id, 700);
  connect();
  await sync.flush();
  assert.equal(server.users.size, 0);

  await sync.reconnectAfterLocalLogin(local(user.id), CREDENTIALS);
  await sync.flush();
  assert.equal(onServer(user.id).mine[TODAY], 700);
});

// ---------- ログアウト（監査 C-03） ----------

/** 画面の「ログアウトする」と 同じ 順で 呼ぶ */
const logout = (id: string) => {
  store.logoutAppUser();
  sync.logoutFromServer(id);
};

test('ログアウト：残りを 送ってから 合言葉を 失効させ、この端末の 記録を 消す', async () => {
  const user = await connected();
  store.recordSteps(user.id, 800);
  logout(user.id);
  await sync.flush();
  assert.equal(onServer(user.id).mine[TODAY], 800);
  assert.equal(server.tokens.size, 0);
  assert.equal(store.findUser(user.id), null);
  const sent = server.calls.length;
  await sync.flush();
  assert.equal(server.calls.length, sent);
});

test('ログアウト：通信できない 間は 消さない。つながった ときに つづきを する', async () => {
  const user = await connected();
  server.down = true;
  store.recordSteps(user.id, 800);
  logout(user.id);
  await sync.flush();
  assert.equal(local(user.id).days[TODAY], 800);
  server.down = false;
  await sync.flush();
  assert.equal(onServer(user.id).mine[TODAY], 800);
  assert.equal(store.findUser(user.id), null);
});

test('ログアウト：失効が できなかった ときも 消さず、あとで やりなおす', async () => {
  const user = await connected();
  server.failing.add('hoho_revoke_token');
  logout(user.id);
  await sync.flush();
  assert.ok(store.findUser(user.id));
  server.failing.clear();
  await sync.flush();
  assert.equal(store.findUser(user.id), null);
  assert.equal(server.tokens.size, 0);
});

test('ログアウト：サーバーに 記録が そろっていない 人（合言葉が 使えない・登録を 断られた）は 消さない', async () => {
  const lost = await tokenLost();
  logout(lost.id);
  await sync.flush();
  assert.equal(local(lost.id).days[TODAY], 120);

  server.replies.hoho_register_user = { status: 'already_exists' };
  const refused = register({ name: '別の人' });
  await sync.flush();
  logout(refused.id);
  await sync.flush();
  assert.ok(store.findUser(refused.id));
});

test('ログアウト：片づけの 前に 入りなおした 人は 消さず、つづけて 使える', async () => {
  const user = await connected();
  server.down = true;
  logout(user.id);
  await sync.flush();
  store.loginAs(user.id);
  server.down = false;
  const tries = server.count('hoho_revoke_token');
  await sync.flush();
  store.recordSteps(user.id, 90);
  await sync.flush();
  assert.ok(store.findUser(user.id));
  assert.equal(server.count('hoho_revoke_token'), tries);
  assert.equal(server.tokens.size, 1);
  assert.equal(onServer(user.id).mine[TODAY], 90);
});

test('ログアウト：接続の値が ないときは、ここにしか ない 記録なので 消さない', async () => {
  disconnect();
  const user = register();
  logout(user.id);
  await sync.flush();
  assert.ok(store.findUser(user.id));
});

// サーバーとの同期の動作テスト：登録・歩数の送信・別の端末でのログイン・つながらないときの動きを、実際に画面を押して確かめる。
// 使い方：`npm run e2e:sync`（このテストが 自分で 開発サーバーを mode=e2e-sync で 起動する。接続先は にせの https://hoho-e2e.invalid）。
// サーバー（Supabase）の関数は、このファイルの中の にせのサーバーで 置きかえる。本物のサーバーには つながない。
// ブラウザは入っている Chrome を使う（E2E_CHANNEL=msedge で Edge）。

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.SYNC_PORT || 5181);
const BASE = `http://127.0.0.1:${PORT}/`;
const CHANNEL = process.env.E2E_CHANNEL || 'chrome';
const FAKE = 'https://hoho-e2e.invalid';
const KEY = 'sb_publishable_e2e';
const TIMEOUT = 8000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
/** 条件が 満たされるまで 待つ。満たされた値を 返す */
const until = async (fn, ms, msg) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`時間内に ならなかった：${msg}`);
    await sleep(100);
  }
};
const ymd = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// ---------- にせのサーバー（supabase/migrations の関数と 同じ 返事を 返す） ----------

function createFakeServer() {
  const users = new Map();
  const tokens = new Map();
  const attempts = new Map();
  const log = [];
  const state = { down: false };
  const key = (s) => s.normalize('NFKC').replace(/\s+/g, '');
  const nowIso = () => new Date().toISOString();

  const payload = (u, deviceId) => ({
    userId: u.id,
    registeredAt: u.registeredAt,
    profile: { ...u.profile },
    facilityId: u.facilityId,
    careManagerId: u.careManagerId,
    shares: Object.fromEntries(u.shares),
    game: u.game ? { ...u.game } : null,
    days: [...u.days.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([date, per]) => ({ date, mine: per.get(deviceId) ?? 0, total: [...per.values()].reduce((s, n) => s + n, 0) })),
    lastReceivedAt: u.lastReceivedAt,
  });

  const rpc = {
    hoho_register_user(a) {
      if (typeof a.p_token !== 'string' || a.p_token.length < 32 || !a.p_user_id || !a.p_device_id || !a.p_profile?.name) return { status: 'invalid' };
      const exists = users.get(a.p_user_id);
      if (exists) return tokens.get(a.p_token)?.userId === a.p_user_id ? { status: 'ok', received_at: exists.lastReceivedAt } : { status: 'already_exists' };
      const p = a.p_profile;
      const u = {
        id: a.p_user_id,
        registeredAt: a.p_registered_at,
        nameKey: key(p.name),
        profile: { name: p.name.trim(), birthday: p.birthday, letter: p.letter ?? null, nickname: p.nickname, gender: p.gender, heightCm: p.heightCm, weightKg: p.weightKg, dailyGoalSteps: p.dailyGoalSteps, textSize: p.textSize ?? 'normal' },
        facilityId: p.facilityId ?? null,
        careManagerId: p.careManagerId ?? null,
        shares: new Map(Object.entries(a.p_shares ?? {})),
        game: a.p_game ? { ...a.p_game } : null,
        days: new Map(),
        lastReceivedAt: nowIso(),
      };
      users.set(u.id, u);
      tokens.set(a.p_token, { userId: u.id, deviceId: a.p_device_id });
      return { status: 'ok', received_at: u.lastReceivedAt };
    },
    hoho_login_user(a) {
      // まちがいは 名前ごとに 数える。文字を 決めた人は 文字が 合わないと 入れない。同じ組み合わせが 何人もいれば 先に 作られた人
      const k = `name|${key(a.p_name)}`;
      const att = attempts.get(k) ?? { fails: 0, until: 0 };
      if (att.until > Date.now()) return { status: 'wait', seconds: Math.ceil((att.until - Date.now()) / 1000) };
      const found = [...users.values()].find(
        (u) => u.nameKey === key(a.p_name) && u.profile.birthday === a.p_birthday && (u.profile.letter == null || u.profile.letter === a.p_letter),
      );
      if (!found) {
        att.fails += 1;
        if (att.fails >= 5) {
          att.fails = 0;
          att.until = Date.now() + 60_000;
        }
        attempts.set(k, att);
        return { status: 'no' };
      }
      attempts.delete(k);
      tokens.set(a.p_token, { userId: found.id, deviceId: a.p_device_id });
      return { status: 'ok', user: payload(found, a.p_device_id) };
    },
    hoho_push_changes(a) {
      const t = tokens.get(a.p_token);
      if (!t) return { status: 'invalid_token' };
      const u = users.get(t.userId);
      let skipped = 0;
      for (const c of a.p_changes) {
        if (c.type === 'day') {
          const per = u.days.get(c.date) ?? new Map();
          per.set(t.deviceId, Math.max(per.get(t.deviceId) ?? 0, c.steps));
          u.days.set(c.date, per);
        } else if (c.type === 'game') {
          const cur = u.game;
          if (!cur || c.game.totalSteps > cur.totalSteps || (c.game.totalSteps === cur.totalSteps && c.game.lap > cur.lap)) u.game = { ...c.game };
        } else if (c.type === 'profile') Object.assign(u.profile, c.profile);
        else if (c.type === 'goal') {
          // 本物と同じ：目標の 変更日時より 新しいときだけ
          if (!u.goalChangedAt || c.changedAt > u.goalChangedAt) {
            u.profile.dailyGoalSteps = c.dailyGoalSteps;
            u.goalChangedAt = c.changedAt;
          }
        } else if (c.type === 'share') u.shares.set(c.target, { agreed: c.agreed, changedAt: c.changedAt });
        else skipped += 1;
      }
      u.lastReceivedAt = nowIso();
      return { status: 'ok', received_at: u.lastReceivedAt, skipped };
    },
    hoho_pull_goal(a) {
      const t = tokens.get(a.p_token);
      if (!t) return { status: 'invalid_token' };
      const u = users.get(t.userId);
      return { status: 'ok', dailyGoalSteps: u.profile.dailyGoalSteps, goalChangedAt: u.goalChangedAt ?? null };
    },
    hoho_revoke_token(a) {
      tokens.delete(a.p_token);
      return { status: 'ok' };
    },
  };

  return {
    users,
    log,
    state,
    calls: (name) => log.filter((c) => c.name === name && !c.failed),
    handle: (name, args) => (rpc[name] ? rpc[name](args) : { status: 'invalid' }),
    /** その日の 全端末の合計 */
    dayTotal: (userId, date) => {
      const per = users.get(userId)?.days.get(date);
      return per ? [...per.values()].reduce((s, n) => s + n, 0) : 0;
    },
    deviceDay: (userId, date, deviceId) => users.get(userId)?.days.get(date)?.get(deviceId) ?? 0,
  };
}

const server = createFakeServer();

// ---------- 開発サーバー・ブラウザ ----------

const vite = spawn(process.execPath, [path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), '--host', '127.0.0.1', '--mode', 'e2e-sync', '--port', String(PORT), '--strictPort'], {
  cwd: ROOT,
  stdio: ['ignore', 'pipe', 'pipe'],
});
let viteOut = '';
vite.stdout.on('data', (d) => (viteOut += d));
vite.stderr.on('data', (d) => (viteOut += d));
const stopVite = () => {
  if (!vite.killed) vite.kill();
};
process.on('exit', stopVite);

const waitForVite = async () => {
  for (let i = 0; i < 100; i += 1) {
    try {
      if ((await fetch(BASE)).ok) return;
    } catch {
      // まだ 起動していない
    }
    await sleep(300);
  }
  throw new Error(`開発サーバーが 起動しない：${viteOut.slice(-400)}`);
};
await waitForVite();

const browser = await chromium.launch({ channel: CHANNEL });
const results = [];
const problems = [];
const hosts = new Set();

/** 別の端末として 使う（保存領域が べつの ブラウザ）。にせのサーバーを 取りつける */
async function newDevice() {
  const context = await browser.newContext({ viewport: { width: 1500, height: 1100 } });
  await context.route(/fonts\.(googleapis|gstatic)\.com/, (route) =>
    route.fulfill({ status: 200, contentType: route.request().url().includes('googleapis') ? 'text/css' : 'font/woff2', body: '' }),
  );
  await context.route(`${FAKE}/**`, async (route) => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const name = new URL(req.url()).pathname.split('/').pop();
    const entry = { name, args: JSON.parse(req.postData() || '{}'), headers: req.headers(), failed: false };
    server.log.push(entry);
    if (server.state.down) {
      entry.failed = true;
      return route.abort('failed');
    }
    return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(server.handle(name, entry.args)) });
  });
  context.on('request', (req) => hosts.add(new URL(req.url()).host));
  const page = await context.newPage();
  page.setDefaultTimeout(TIMEOUT);
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') problems.push(`console.${m.type()}: ${m.text()} ${m.location().url ?? ''}`);
  });
  const dev = {
    context,
    page,
    hash: () => page.evaluate(() => location.hash.replace(/^#/, '')),
    go: async (id) => {
      await page.evaluate((h) => (location.hash = h), id);
      await page.waitForFunction((h) => location.hash === `#${h}`, id);
    },
    waitHash: (id) => page.waitForFunction((h) => location.hash === `#${h}`, id),
    btn: (name) => page.getByRole('button', { name, exact: true }),
    open: async () => {
      await page.goto(BASE);
      await page.waitForSelector('aside');
    },
    deviceId: () => page.evaluate(() => JSON.parse(localStorage.getItem('hoho.sync.v1') ?? '{}').deviceId ?? null),
    outboxSize: () => page.evaluate(() => JSON.parse(localStorage.getItem('hoho.sync.v1') ?? '{}').outbox?.length ?? 0),
    /** 確認パネルの「2,345歩 歩いて 止まったことにする」 */
    walk: async () => {
      await dev.go('home');
      await page.getByRole('button', { name: /^2,345歩 歩いて 止まったことにする/ }).click();
      await dev.waitHash('adventure-result');
    },
  };
  return dev;
}

const test = async (name, fn) => {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  OK  ${name}`);
  } catch (e) {
    results.push({ name, ok: false, why: String(e.message || e).split('\n')[0] });
    console.log(`  NG  ${name}\n      ${String(e.message || e).split('\n')[0]}`);
  }
};

/** ログインの 画面を 最後の「アプリに入る」まで 進める（押すのは 呼んだ側） */
async function fillLogin(dev, { name, birthday, letter }) {
  const { page } = dev;
  await dev.go('login-name');
  await page.getByRole('textbox').fill(name);
  await dev.btn('つぎへ').click();
  await dev.waitHash('login-birthday');
  const pick = async (part, radio) => {
    await page.locator(`#login-birthday-${part}`).click();
    // 月・日は 完全に 同じ名前だけ（「3日」が「13日」「23日」に 当たらないように）。年は 正規表現
    await page.getByRole('dialog').getByRole('radio', { name: radio, exact: typeof radio === 'string' }).click();
    await page.getByRole('dialog').waitFor({ state: 'detached' });
  };
  await pick('year', new RegExp(`（${birthday.year}年）`));
  await pick('month', `${birthday.month}月`);
  await pick('day', `${birthday.day}日`);
  await page.getByRole('button', { name: /^(つぎへ|アプリに入る)$/ }).click();
  await page.waitForFunction(() => /^#(login-letter|home)$/.test(location.hash));
  if ((await dev.hash()) === 'login-letter') await page.getByRole('radio', { name: letter, exact: true }).click();
}

const HANAKO = { name: '山田 花子', birthday: { year: 1947, month: 5, day: 3 }, letter: 'H' };
const today = ymd();
let userId = null;
let tokenA = null;
let deviceA = null;

const A = await newDevice();

// ---- 登録 ----
console.log('サーバーとの同期');

await test('01 登録：サーバーに 利用者が 作られる（公開キーだけで 呼ぶ。Authorization は つけない）', async () => {
  await A.open();
  const draft = {
    name: HANAKO.name,
    birthday: HANAKO.birthday,
    letter: HANAKO.letter,
    nickname: 'はなこ',
    gender: 'female',
    heightCm: 152,
    weightKg: 50,
    dailyGoalSteps: 5000,
    shareConsent: { agreed: true, decidedAt: new Date().toISOString() },
  };
  // 登録の途中の入力は 端末に 残る（hoho.registrationDraft）。全部そろえて 最後の「つぎへ」だけ 押す
  await A.page.evaluate((d) => localStorage.setItem('hoho.registrationDraft', JSON.stringify(d)), draft);
  await A.page.reload();
  await A.page.waitForSelector('aside');
  await A.go('register-permission');
  await A.btn('つぎへ').click();
  await A.waitHash('register-ready');
  const call = await until(() => server.calls('hoho_register_user')[0], 8000, '登録が サーバーに 届く');
  const a = call.args;
  assert(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(a.p_user_id), `利用者ID が UUID でない：${a.p_user_id}`);
  assert(/^[A-Za-z0-9_-]{43}$/.test(a.p_token), '合言葉の形が ちがう');
  assert(a.p_profile.name === HANAKO.name && a.p_profile.birthday === '1947-05-03' && a.p_profile.letter === 'H', 'プロフィールが ちがう');
  assert(a.p_shares.facility.agreed === true && a.p_game.totalSteps === 0, '共有・ゲームの記録が ちがう');
  assert(call.headers.apikey === KEY, '公開キーが ついていない');
  assert(!call.headers.authorization, 'Authorization が ついている');
  userId = a.p_user_id;
  tokenA = a.p_token;
  deviceA = await A.deviceId();
  assert(a.p_device_id === deviceA, '端末の ID が ちがう');
  assert(server.users.has(userId), 'にせのサーバーに 利用者が ない');
});

await test('02 歩くと、少しあとに「この端末の その日の合計」と ゲームの記録が 送られる（pending は 送らない）', async () => {
  await A.walk();
  const call = await until(() => server.calls('hoho_push_changes').find((c) => c.args.p_changes.some((x) => x.type === 'day' && x.steps === 2345)), 25000, '歩数が 送られる');
  assert(call.args.p_token === tokenA, '登録のときの 合言葉と ちがう');
  const game = call.args.p_changes.find((x) => x.type === 'game');
  assert(game && game.game.totalSteps === 2345, 'ゲームの累計の歩数が 送られていない');
  assert(!('pending' in game.game) && !('v' in game.game), '画面用の pending が 送られている');
  assert(call.args.p_changes.find((x) => x.type === 'day').date === today, '日付が ちがう');
  assert(server.dayTotal(userId, today) === 2345, 'サーバーの その日の合計が 2,345 でない');
  assert(server.users.get(userId).game.totalSteps === 2345, 'サーバーの ゲームの記録が かわっていない');
});

await test('03 画面が隠れたときは 10秒を待たず すぐ 送る', async () => {
  await A.walk();
  const before = server.calls('hoho_push_changes').length;
  await A.page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await until(() => server.calls('hoho_push_changes').slice(before).find((c) => c.args.p_changes.some((x) => x.type === 'day' && x.steps === 4690)), 4000, '隠れたときに 送られる');
  await A.page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  assert(server.dayTotal(userId, today) === 4690, 'サーバーの合計が 4,690 でない');
});

await test('04 つながらない間に 歩いても 記録は 残り、つながると 送られる', async () => {
  server.state.down = true;
  await A.walk();
  await until(() => server.log.some((c) => c.failed), 25000, '送ろうとして 失敗する');
  assert(server.dayTotal(userId, today) === 4690, 'つながらないのに サーバーの合計が かわった');
  assert((await A.outboxSize()) >= 1, '送れなかった分が ブラウザに 残っていない');
  server.state.down = false;
  await A.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await until(() => server.dayTotal(userId, today) === 7035, 8000, 'つながったあとに 7,035 が 送られる');
  await until(async () => (await A.outboxSize()) === 0, 3000, '送れた分が 消える');
});

// ---- 別の端末 ----
let deviceB = null;
let B = null;

await test('05 別の端末で ログインすると、サーバーから 歩数・レベルが もどる', async () => {
  B = await newDevice();
  await B.open();
  await fillLogin(B, HANAKO);
  await B.btn('アプリに入る').click();
  await B.waitHash('home');
  await B.page.locator('aside').getByText(/今日 7,035歩/).first().waitFor({ state: 'visible' });
  const call = server.calls('hoho_login_user')[0];
  assert(call.args.p_birthday === '1947-05-03' && call.args.p_letter === 'H' && call.args.p_name === HANAKO.name, 'ログインの送り先が ちがう');
  assert(/^[A-Za-z0-9_-]{43}$/.test(call.args.p_token), 'ログインの合言葉の形が ちがう');
  assert(call.headers.apikey === KEY && !call.headers.authorization, 'キーの つけかたが ちがう');
  deviceB = await B.deviceId();
  assert(deviceB && deviceB !== deviceA, '端末の ID が 同じ');
  assert(call.args.p_device_id === deviceB, '端末の ID が ちがう');
  const level = await B.page.locator('aside').getByText(/レベル\d+・今日 7,035歩/).first().innerText();
  assert(/レベル([2-9]|\d{2,})/.test(level), `レベルが もどっていない：${level}`);
});

await test('06 別の端末で 歩いた分は 足される（この端末の分だけを 送り、サーバーが 足す）', async () => {
  await B.walk();
  await until(() => server.deviceDay(userId, today, deviceB) === 2345, 25000, 'B の 2,345 が 送られる');
  assert(server.deviceDay(userId, today, deviceA) === 7035, 'A の分が かわった');
  assert(server.dayTotal(userId, today) === 9380, `合計が 9,380 でない（${server.dayTotal(userId, today)}）`);
  assert(server.users.get(userId).game.totalSteps === 9380, 'ゲームの累計が 9,380 でない');
});

// ---- ログインの失敗 ----
await test('07 ログインの まちがい：どれが合わないかは 言わず、5回つづくと 待たされる', async () => {
  const C = await newDevice();
  await C.open();
  const wrong = { name: '存在しない 人', birthday: { year: 1950, month: 1, day: 1 }, letter: 'Z' };
  await fillLogin(C, wrong);
  const enter = C.btn('アプリに入る');
  for (let i = 1; i <= 5; i += 1) {
    await enter.click();
    await until(() => server.calls('hoho_login_user').filter((c) => c.args.p_name === wrong.name).length === i, 4000, `${i}回目が 届く`);
    await C.page.getByText('どれかが 登録とちがうようです').first().waitFor({ state: 'visible' });
  }
  await enter.click();
  await C.page.getByText(/あと 1分ほどで もう一度 できます/).first().waitFor({ state: 'visible' });
  assert((await C.hash()) === 'login-letter', '失敗したのに 画面が かわった');
  await C.context.close();
});

await test('08 ログインのとき つながらなければ「つながりません」と出て、つながれば 入れる（記録は そのまま）', async () => {
  const D = await newDevice();
  await D.open();
  await fillLogin(D, HANAKO);
  server.state.down = true;
  await D.btn('アプリに入る').click();
  await D.page.getByText(/ネットに つながりませんでした/).first().waitFor({ state: 'visible' });
  assert((await D.hash()) === 'login-letter', 'つながらないのに 画面が かわった');
  server.state.down = false;
  await D.btn('アプリに入る').click();
  await D.waitHash('home');
  await D.page.locator('aside').getByText(/今日 9,380歩/).first().waitFor({ state: 'visible' });
  await D.context.close();
});

// ---- ログアウト ----
const logout = async (dev) => {
  await dev.go('me-profile');
  await dev.page.getByRole('button', { name: /ログアウトする$/ }).first().click();
  await dev.page.getByRole('dialog', { name: 'ログアウトの確認' }).getByRole('button', { name: 'ログアウトする', exact: true }).click();
  await dev.waitHash('start');
};
/** この端末に 残っている 利用者（サンプルは のぞく）の数と、合言葉の数 */
const left = (dev) =>
  dev.page.evaluate(() => ({
    users: JSON.parse(localStorage.getItem('hoho.v2') ?? '{}').users?.filter((u) => !u.sample).length ?? 0,
    tokens: Object.keys(JSON.parse(localStorage.getItem('hoho.sync.v1') ?? '{}').accounts ?? {}).length,
  }));
const isEmpty = async (dev) => {
  const n = await left(dev);
  return n.users === 0 && n.tokens === 0;
};

await test('09 ログアウトすると 合言葉を 失効させ、この端末の 記録を 消す。次は サーバーから 取りこんで 入る（C-03）', async () => {
  await logout(A);
  await until(() => server.calls('hoho_revoke_token').some((c) => c.args.p_token === tokenA), 8000, '合言葉が 失効する');
  await until(() => isEmpty(A), 3000, 'この端末の 記録と 合言葉が 消える');
  const before = server.calls('hoho_login_user').length;
  await fillLogin(A, HANAKO);
  await A.btn('アプリに入る').click();
  await A.waitHash('home');
  await A.page.locator('aside').getByText(/今日 9,380歩/).first().waitFor({ state: 'visible' });
  assert(server.calls('hoho_login_user').length === before + 1, 'ログアウトしたのに この端末の 記録で 入った');
  assert((await A.deviceId()) === deviceA, '端末の ID が かわった');
});

await test('10 つながらない間に ログアウトしても、歩数と「見せるのを やめる」は つながったあとに 届き、それから 消える（C-03）', async () => {
  const revoked = server.calls('hoho_revoke_token').length;
  const total = server.dayTotal(userId, today);
  server.state.down = true;
  await A.walk();
  await A.go('me-share');
  await A.page.getByRole('button', { name: '見せるのを やめる', exact: true }).first().click();
  await A.page.getByRole('dialog', { name: '見せるのをやめる確認' }).getByRole('button', { name: '見せるのを やめる', exact: true }).click();
  await logout(A);
  await sleep(500);
  assert((await left(A)).users === 1, '届いていないのに この端末の 記録を 消した');
  server.state.down = false;
  await A.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await until(() => server.calls('hoho_revoke_token').length === revoked + 1, 8000, '合言葉が 失効する');
  assert(server.dayTotal(userId, today) === total + 2345, '歩数が 届いていない');
  assert([...server.users.get(userId).shares.values()].filter((s) => !s.agreed).length === 1, '「見せるのを やめる」が 届いていない');
  await until(() => isEmpty(A), 3000, 'この端末の 記録と 合言葉が 消える');
});

await test('11 つながらない間に ログアウトして 入りなおした人は、そのまま 使える（記録を 消さない）', async () => {
  await fillLogin(A, HANAKO);
  await A.btn('アプリに入る').click();
  await A.waitHash('home');
  const total = server.dayTotal(userId, today);
  const revoked = server.calls('hoho_revoke_token').length;
  server.state.down = true;
  await logout(A);
  await fillLogin(A, HANAKO);
  await A.btn('アプリに入る').click();
  await A.waitHash('home');
  await A.walk();
  server.state.down = false;
  await A.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await until(() => server.dayTotal(userId, today) === total + 2345, 8000, '入りなおしたあとの 歩数が 届く');
  assert((await left(A)).users === 1, '入りなおしたのに 記録が 消えた');
  assert(server.calls('hoho_revoke_token').length === revoked, '入りなおしたのに 合言葉を 失効させた');
});

// ---- まとめ ----
await test('12 サーバーへの 呼び出しは すべて 公開キーだけ。ほかの サイトには つながない', async () => {
  assert(server.log.length > 0, '呼び出しが ない');
  for (const c of server.log) {
    assert(c.headers.apikey === KEY, `${c.name} に 公開キーが ない`);
    assert(!c.headers.authorization, `${c.name} に Authorization が ついている`);
  }
  const unexpected = [...hosts].filter((h) => h !== `127.0.0.1:${PORT}` && h !== 'hoho-e2e.invalid' && !/(^|\.)fonts\.(googleapis|gstatic)\.com$/.test(h));
  assert(unexpected.length === 0, `ほかの サイトに つないでいる：${unexpected.join(', ')}`);
});

await test('13 画面のエラー・警告が出ていない（つながらないテストで わざと失敗させた通信は のぞく）', async () => {
  const filtered = problems.filter((p) => !/favicon\.ico|fonts\.(googleapis|gstatic)|hoho-e2e\.invalid|Failed to load resource|ERR_FAILED/i.test(p));
  assert(filtered.length === 0, filtered.slice(0, 3).join(' / '));
});

await browser.close();
stopVite();
const ng = results.filter((r) => !r.ok);
console.log(`\n${results.length - ng.length}/${results.length} 件が通りました`);
if (ng.length) {
  console.log('通らなかったもの：');
  for (const r of ng) console.log(`  - ${r.name}: ${r.why}`);
  process.exit(1);
}
process.exit(0);

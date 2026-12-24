// 管理者画面のサーバー連携の動作テスト：入口コードでの分岐・管理者ログイン・一覧・測定結果・目標変更・担当などの変更・共有停止・ログアウトを検証する。
// 使い方：`npm run e2e:admin`（このテストが 自分で 開発サーバーを mode=e2e-sync で起動する。本物のサーバーにはつながない）

import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.ADMIN_SYNC_PORT || 5182);
const BASE = `http://127.0.0.1:${PORT}/`;
const CHANNEL = process.env.E2E_CHANNEL || 'chrome';
const FAKE = 'https://hoho-e2e.invalid';
const KEY = 'sb_publishable_e2e';
const TIMEOUT = 8000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const until = async (fn, ms, msg) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`時間内に ならなかった：${msg}`);
    await sleep(100);
  }
};
/** 日本の日付（本物の サーバーと 同じ）。back 日前 */
const ymd = (back = 0) => new Date(Date.now() + (9 - back * 24) * 3_600_000).toISOString().slice(0, 10);

// ---------- にせのサーバー（利用者同期 + 管理者RPC） ----------

function createFakeServer() {
  const users = new Map();
  const tokens = new Map();
  const adminSessions = new Map();
  const adminAttempts = new Map();
  const log = [];
  const state = { down: false };
  const key = (s) => s.normalize('NFKC').replace(/\s+/g, '');
  const nowIso = () => new Date().toISOString();

  const admins = new Map([
    [
      'temari-tamura01',
      { id: 'temari-tamura01', password: 'staff-pass', name: '田村 美咲', role: 'staff', organization: 'てまりフィットネス 〇〇店', facilityId: 'temari-01' },
    ],
    [
      'cm-sato-0412',
      { id: 'cm-sato-0412', password: 'cm-pass', name: '佐藤 恵子', role: 'careManager', organization: 'ケアマネージャー', facilityId: 'temari-01' },
    ],
    [
      'cm-kimura-0207',
      { id: 'cm-kimura-0207', password: 'kimura-pass', name: '木村 和也', role: 'careManager', organization: 'ケアマネージャー', facilityId: 'temari-01' },
    ],
  ]);

  // 他施設・未同意・別担当の確認用ユーザーを事前配置
  users.set('00000000-0000-4000-a000-000000000091', {
    id: '00000000-0000-4000-a000-000000000091',
    registeredAt: '2026-12-01T00:00:00.000Z',
    nameKey: key('別施設 太郎'),
    profile: { name: '別施設 太郎', birthday: '1945-01-01', letter: 'B', nickname: 'たろう', gender: 'male', heightCm: 165, weightKg: 60, dailyGoalSteps: 4000, textSize: 'normal' },
    kana: 'べつしせつ たろう',
    careLevel: '要介護1',
    facilityId: 'other-99',
    careManagerId: 'cm-other',
    shares: new Map([
      ['facility', { agreed: true, changedAt: '2026-12-01T00:00:00.000Z' }],
      ['careManager', { agreed: true, changedAt: '2026-12-01T00:00:00.000Z' }],
    ]),
    game: null,
    days: new Map([[ymd(), new Map([['dev-other', 1500]])]]),
    lastReceivedAt: nowIso(),
  });
  users.set('00000000-0000-4000-a000-000000000092', {
    id: '00000000-0000-4000-a000-000000000092',
    registeredAt: '2026-12-01T00:00:00.000Z',
    nameKey: key('未同意 次郎'),
    profile: { name: '未同意 次郎', birthday: '1946-02-02', letter: 'M', nickname: 'じろう', gender: 'male', heightCm: 162, weightKg: 58, dailyGoalSteps: 3000, textSize: 'normal' },
    kana: 'みどうい じろう',
    careLevel: '要支援2',
    facilityId: 'temari-01',
    careManagerId: 'cm-sato-0412',
    shares: new Map([
      ['facility', { agreed: false, changedAt: '2026-12-01T00:00:00.000Z' }],
      ['careManager', { agreed: false, changedAt: '2026-12-01T00:00:00.000Z' }],
    ]),
    game: null,
    days: new Map([[ymd(), new Map([['dev-unagreed', 900]])]]),
    lastReceivedAt: nowIso(),
  });
  users.set('00000000-0000-4000-a000-000000000093', {
    id: '00000000-0000-4000-a000-000000000093',
    registeredAt: '2026-12-01T00:00:00.000Z',
    nameKey: key('他担当 三郎'),
    profile: { name: '他担当 三郎', birthday: '1948-03-03', letter: 'S', nickname: 'さぶろう', gender: 'male', heightCm: 160, weightKg: 55, dailyGoalSteps: 4500, textSize: 'normal' },
    kana: 'たたんと さぶろう',
    careLevel: '要支援1',
    facilityId: 'temari-01',
    careManagerId: 'cm-kimura-0207',
    shares: new Map([
      ['facility', { agreed: false, changedAt: '2026-12-01T00:00:00.000Z' }],
      ['careManager', { agreed: true, changedAt: '2026-12-01T00:00:00.000Z' }],
    ]),
    game: null,
    days: new Map([[ymd(), new Map([['dev-kimura', 2100]])]]),
    lastReceivedAt: nowIso(),
  });

  const canSee = (admin, u) => {
    if (admin.role === 'staff') {
      return u.facilityId === admin.facilityId && u.shares.get('facility')?.agreed === true;
    }
    return u.careManagerId === admin.id && u.shares.get('careManager')?.agreed === true;
  };

  // 目標の 変わり目（日付 → その日からの 目標。20261225170000 の hoho.daily_goals と 同じ）
  const setGoalOf = (u, goal, day = ymd()) => {
    u.goals ??= new Map([[u.registeredAt.slice(0, 10), u.profile.dailyGoalSteps]]);
    u.goals.set(day, goal);
    u.profile.dailyGoalSteps = goal;
  };
  const goalOn = (u, day) => {
    const changes = [...(u.goals ?? [])].sort(([a], [b]) => (a < b ? -1 : 1));
    return (changes.filter(([from]) => from <= day).at(-1) ?? changes[0] ?? [day, u.profile.dailyGoalSteps])[1];
  };

  // 本物と 同じ形（20261225170000）：生年月日・性別・身長・体重は 返さず、年齢・距離・カロリーを 計算して 返す
  const adminUserJson = (u, detail) => {
    const p = u.profile;
    const km = (steps) => Number(((steps * Math.round(p.heightCm * 0.37)) / 100000).toFixed(1));
    const kcal = (steps) => Math.round(steps * p.weightKg * 0.00062);
    const daysObj = {};
    for (const [date, per] of u.days.entries()) {
      if (detail ? date >= ymd(34) : date === ymd() || date === ymd(7)) {
        daysObj[date] = [...per.values()].reduce((sum, n) => sum + n, 0);
      }
    }
    const todaySteps = daysObj[ymd()] ?? 0;
    return {
      id: u.id,
      name: u.profile.name,
      kana: u.kana ?? null,
      age: Number(ymd().slice(0, 4)) - Number(p.birthday.slice(0, 4)) - (ymd().slice(5) < p.birthday.slice(5) ? 1 : 0),
      careLevel: u.careLevel ?? null,
      dailyGoalSteps: u.profile.dailyGoalSteps,
      facilityId: u.facilityId,
      careManagerId: u.careManagerId,
      careManagerName: u.careManagerId ? admins.get(u.careManagerId)?.name ?? null : null,
      lastSyncAt: u.lastReceivedAt,
      registeredAt: u.registeredAt,
      todaySteps,
      todayDistanceKm: km(todaySteps),
      todayKcal: kcal(todaySteps),
      days: daysObj,
      ...(detail && {
        dailyMetrics: Object.fromEntries(Object.entries(daysObj).map(([date, steps]) => [date, { steps, distanceKm: km(steps), kcal: kcal(steps) }])),
        dayGoals: Object.fromEntries(Array.from({ length: 35 }, (_, n) => [ymd(n), goalOn(u, ymd(n))])),
      }),
    };
  };

  const rpc = {
    hoho_register_user(a) {
      const p = a.p_profile;
      const u = {
        id: a.p_user_id,
        registeredAt: a.p_registered_at,
        nameKey: key(p.name),
        profile: { ...p },
        kana: null,
        careLevel: null,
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
    hoho_push_changes(a) {
      const t = tokens.get(a.p_token);
      if (!t) return { status: 'invalid_token' };
      const u = users.get(t.userId);
      for (const c of a.p_changes) {
        if (c.type === 'day') {
          const per = u.days.get(c.date) ?? new Map();
          per.set(t.deviceId, Math.max(per.get(t.deviceId) ?? 0, c.steps));
          u.days.set(c.date, per);
        } else if (c.type === 'game') u.game = { ...c.game };
        else if (c.type === 'profile') Object.assign(u.profile, c.profile);
        else if (c.type === 'goal') {
          // 本物と同じ：目標の 変更日時より 新しいときだけ（20261218100000_hoho_goal_sync.sql）
          if (!u.goalChangedAt || c.changedAt > u.goalChangedAt) {
            setGoalOf(u, c.dailyGoalSteps);
            u.goalChangedAt = c.changedAt;
          }
        } else if (c.type === 'share') u.shares.set(c.target, { agreed: c.agreed, changedAt: c.changedAt });
      }
      u.lastReceivedAt = nowIso();
      return { status: 'ok', received_at: u.lastReceivedAt, skipped: 0 };
    },
    hoho_pull_goal(a) {
      const t = tokens.get(a.p_token);
      if (!t) return { status: 'invalid_token' };
      const u = users.get(t.userId);
      return { status: 'ok', dailyGoalSteps: u.profile.dailyGoalSteps, goalChangedAt: u.goalChangedAt ?? null };
    },
    hoho_admin_login(a) {
      const id = String(a.p_id ?? '').normalize('NFKC').trim();
      const att = adminAttempts.get(id) ?? { fails: 0, until: 0 };
      if (att.until > Date.now()) return { status: 'wait', seconds: Math.ceil((att.until - Date.now()) / 1000) };
      const account = admins.get(id);
      if (!account || account.password !== a.p_password) {
        att.fails += 1;
        if (att.fails >= 5) {
          att.fails = 0;
          att.until = Date.now() + 60_000;
        }
        adminAttempts.set(id, att);
        return { status: 'no' };
      }
      adminAttempts.delete(id);
      const token = randomBytes(32).toString('hex');
      adminSessions.set(token, account.id);
      const { password: _, ...safe } = account;
      return { status: 'ok', token, account: safe };
    },
    hoho_admin_me(a) {
      const adminId = adminSessions.get(a.p_token);
      if (!adminId) return { status: 'invalid_token' };
      const { password: _, ...safe } = admins.get(adminId);
      return { status: 'ok', account: safe };
    },
    hoho_admin_logout(a) {
      adminSessions.delete(a.p_token);
      return { status: 'ok' };
    },
    hoho_admin_list_users(a) {
      const adminId = adminSessions.get(a.p_token);
      if (!adminId) return { status: 'invalid_token' };
      const admin = admins.get(adminId);
      const visible = [...users.values()].filter((u) => canSee(admin, u)).map((u) => adminUserJson(u, false));
      return { status: 'ok', fetchedAt: nowIso(), today: ymd(), users: visible };
    },
    hoho_admin_get_user(a) {
      const adminId = adminSessions.get(a.p_token);
      if (!adminId) return { status: 'invalid_token' };
      const admin = admins.get(adminId);
      const u = users.get(a.p_user_id);
      if (!u || !canSee(admin, u)) return { status: 'forbidden' };
      return { status: 'ok', fetchedAt: nowIso(), today: ymd(), user: adminUserJson(u, true) };
    },
    hoho_admin_set_goal(a) {
      const adminId = adminSessions.get(a.p_token);
      if (!adminId) return { status: 'invalid_token' };
      const admin = admins.get(adminId);
      const u = users.get(a.p_user_id);
      if (!u || !canSee(admin, u)) return { status: 'forbidden' };
      if (typeof a.p_goal !== 'number' || a.p_goal < 100 || a.p_goal > 100000) return { status: 'invalid' };
      setGoalOf(u, a.p_goal);
      u.goalChangedAt = nowIso();
      return { status: 'ok', dailyGoalSteps: a.p_goal, updatedAt: u.goalChangedAt };
    },
    hoho_admin_list_care_managers(a) {
      const admin = admins.get(adminSessions.get(a.p_token));
      if (!admin) return { status: 'invalid_token' };
      if (admin.role !== 'staff') return { status: 'forbidden' };
      const careManagers = [...admins.values()].filter((m) => m.role === 'careManager' && m.facilityId === admin.facilityId);
      return { status: 'ok', careManagers: careManagers.map(({ id, name, organization }) => ({ id, name, organization })) };
    },
    hoho_admin_update_user_meta(a) {
      const admin = admins.get(adminSessions.get(a.p_token));
      if (!admin) return { status: 'invalid_token' };
      const u = users.get(a.p_user_id);
      if (admin.role !== 'staff' || !u || !canSee(admin, u)) return { status: 'forbidden' };
      if (a.p_care_manager_id && a.p_care_manager_id !== u.careManagerId && admins.get(a.p_care_manager_id)?.role !== 'careManager') return { status: 'invalid' };
      u.careManagerId = a.p_care_manager_id;
      u.careLevel = a.p_care_level;
      u.kana = a.p_kana;
      return { status: 'ok', careManagerId: u.careManagerId, careManagerName: admins.get(u.careManagerId)?.name ?? null, careLevel: u.careLevel, kana: u.kana };
    },
  };

  return {
    users,
    adminSessions,
    log,
    state,
    calls: (name) => log.filter((c) => c.name === name && !c.failed),
    handle: (name, args) => (rpc[name] ? rpc[name](args) : { status: 'invalid' }),
  };
}

const server = createFakeServer();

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

for (let i = 0; i < 100; i += 1) {
  try {
    if ((await fetch(BASE)).ok) break;
  } catch {
    // 待機
  }
  await sleep(300);
}
if (vite.exitCode !== null) throw new Error(`開発サーバーが起動しませんでした：${viteOut.slice(-400)}`);

const browser = await chromium.launch({ channel: CHANNEL });
const results = [];
const problems = [];
const hosts = new Set();

async function newDevice(viewport = { width: 1440, height: 900 }, timezoneId = 'Asia/Tokyo') {
  const context = await browser.newContext({ viewport, timezoneId });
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
    if (m.type() === 'error' || m.type() === 'warning') problems.push(`console.${m.type()}: ${m.text()}`);
  });
  return {
    context,
    page,
    hash: () => page.evaluate(() => location.hash.replace(/^#/, '')),
    go: async (id) => {
      await page.evaluate((h) => (location.hash = h), id);
      await page.waitForFunction((h) => location.hash === `#${h}`, id);
    },
    waitHash: (id) => page.waitForFunction((h) => location.hash === `#${h}`, id),
    btn: (name) => page.getByRole('button', { name, exact: true }),
  };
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

console.log('管理者画面のサーバー連携');

const userDev = await newDevice({ width: 1440, height: 900 });
let hanakoId = null;

await test('01 利用者を登録して歩数を同期すると、サーバーに共有同意と歩数が入る', async () => {
  await userDev.page.goto(BASE);
  await userDev.page.waitForSelector('aside');
  const draft = {
    name: '山田 花子',
    birthday: { year: 1947, month: 5, day: 3 },
    letter: 'H',
    nickname: 'はなこ',
    gender: 'female',
    heightCm: 152,
    weightKg: 50,
    dailyGoalSteps: 5000,
    shareConsent: { agreed: true, decidedAt: new Date().toISOString() },
  };
  await userDev.page.evaluate((d) => localStorage.setItem('hoho.registrationDraft', JSON.stringify(d)), draft);
  await userDev.page.reload();
  await userDev.page.waitForSelector('aside');
  await userDev.go('register-permission');
  await userDev.btn('つぎへ').click();
  await userDev.waitHash('register-ready');
  const regCall = await until(() => server.calls('hoho_register_user')[0], 8000, '登録届く');
  hanakoId = regCall.args.p_user_id;
  await userDev.go('home');
  await userDev.page.getByRole('button', { name: /^2,345歩 歩いて 止まったことにする/ }).click();
  await userDev.waitHash('adventure-result');
  await until(() => server.users.get(hanakoId)?.days.get(ymd()), 20000, '歩数届く');
});

await test('02 スマホ幅：ログイン画面で入口コード 1507 を入れると スマホ版管理者ログインへ分岐する', async () => {
  const phone = await newDevice({ width: 390, height: 844 });
  await phone.page.goto(BASE);
  await phone.go('login-name');
  await phone.page.getByRole('textbox').fill('1507');
  await phone.btn('つぎへ').click();
  await phone.waitHash('admin-login');
  await phone.btn('利用者のログインにもどる').click();
  await phone.waitHash('login-name');
  await phone.context.close();
});

await test('03 PC幅：ログイン画面で全角 １５０７ を入れると PC版管理者ログインへ分岐する', async () => {
  const pc = await newDevice({ width: 1280, height: 800 });
  await pc.page.goto(BASE);
  await pc.go('login-name');
  await pc.page.getByRole('textbox').fill('１５０７');
  await pc.btn('つぎへ').click();
  await pc.waitHash('admin-pc-login');
  await pc.context.close();
});

await test('04 登録では 1507 を名前に使えず、管理者ログインの5回連続失敗で待機表示になる', async () => {
  const pc = await newDevice({ width: 1280, height: 800 });
  await pc.page.goto(BASE);
  await pc.go('register-name');
  await pc.page.getByRole('textbox').fill('1507');
  await pc.btn('つぎへ').click();
  await pc.page.getByText('このお名前は つかえません').waitFor({ state: 'visible' });

  await pc.go('admin-pc-login');
  await pc.page.locator('#admin-pc-id').fill('unknown-id-test');
  for (let i = 1; i <= 5; i += 1) {
    await pc.page.locator('#admin-pc-password').fill('wrong');
    await pc.btn('ログイン').click();
    await pc.page.getByText('アカウントIDか パスワードが ちがいます').waitFor({ state: 'visible' });
  }
  await pc.btn('ログイン').click();
  await pc.page.getByText(/あと \d+秒ほど 待ってから/).waitFor({ state: 'visible' });
  await pc.context.close();
});

const pcAdmin = await newDevice({ width: 1280, height: 800 });

await test('05 施設スタッフ（PC版）：同意した施設利用者のみ表示され、別施設・未同意・施設非共有は出ない', async () => {
  await pcAdmin.page.goto(BASE);
  await pcAdmin.go('admin-pc-login');
  await pcAdmin.page.locator('#admin-pc-id').fill('temari-tamura01');
  await pcAdmin.page.locator('#admin-pc-password').fill('staff-pass');
  await pcAdmin.btn('ログイン').click();
  await pcAdmin.waitHash('admin-pc-list');
  await pcAdmin.page.getByRole('link', { name: '山田 花子', exact: true }).waitFor({ state: 'visible' });
  await pcAdmin.page.getByText('2,345').first().waitFor({ state: 'visible' });
  assert((await pcAdmin.page.getByRole('link', { name: '別施設 太郎', exact: true }).count()) === 0, '別施設の利用者が見えている');
  assert((await pcAdmin.page.getByRole('link', { name: '未同意 次郎', exact: true }).count()) === 0, '未同意の利用者が見えている');
  assert((await pcAdmin.page.getByRole('link', { name: '他担当 三郎', exact: true }).count()) === 0, '施設非共有の利用者が見えている');
});

await test('06 PC測定結果・目標変更：サーバーに保存され、再読み込みしてもセッション・変更が維持される', async () => {
  await pcAdmin.page.getByRole('link', { name: '山田 花子', exact: true }).click();
  await pcAdmin.waitHash('admin-pc-user');
  await pcAdmin.page.getByRole('heading', { name: '山田 花子 さん' }).waitFor({ state: 'visible' });
  // 生年月日・身長・体重が 返ってこなくても、年齢・距離・カロリーが 出る（M-03）
  await pcAdmin.page.getByText(/^\d+歳・なし・担当ケアマネージャー：/).waitFor({ state: 'visible' });
  const age = Number((await pcAdmin.page.getByText(/^\d+歳・なし/).textContent()).match(/^\d+/)[0]);
  assert(age === Number(ymd().slice(0, 4)) - 1947 - (ymd().slice(5) < '05-03' ? 1 : 0), `年齢が ちがう（${age}歳）`);
  await pcAdmin.page.getByRole('region', { name: '移動距離' }).getByText('1.3 km').waitFor({ state: 'visible' });
  await pcAdmin.page.getByRole('region', { name: '消費カロリー' }).getByText('73 kcal').waitFor({ state: 'visible' });
  await pcAdmin.btn('変更する').click();
  await pcAdmin.btn('＋ 500歩').click();
  await pcAdmin.btn('この目標にする').click();
  await pcAdmin.page.getByRole('dialog', { name: '1日の目標歩数を変える' }).waitFor({ state: 'detached' });
  await pcAdmin.page.getByText('5,500').first().waitFor({ state: 'visible' });
  assert(server.users.get(hanakoId)?.profile.dailyGoalSteps === 5500, 'サーバー上の目標歩数が更新されていない');

  await pcAdmin.page.reload();
  await pcAdmin.waitHash('admin-pc-user');
  await pcAdmin.page.getByRole('heading', { name: '山田 花子 さん' }).waitFor({ state: 'visible' });
  await pcAdmin.page.getByText('5,500').first().waitFor({ state: 'visible' });
});

await test('06a ログインは このタブの間だけ 残る（sessionStorage）。閉じて 開きなおすと もう一度 ログインが いる（H-05）', async () => {
  const kept = await pcAdmin.page.evaluate(() => [Object.keys(sessionStorage).includes('hoho.admin.session.v1'), JSON.stringify(localStorage).includes('hoho.admin.session')]);
  assert(kept[0] && !kept[1], `ログインの 置き場所が ちがう（session ${kept[0]}・local ${kept[1]}）`);
  const other = await pcAdmin.context.newPage();
  await other.goto(`${BASE}#admin-pc-list`);
  await other.locator('#admin-pc-id').waitFor({ state: 'visible' });
  await other.close();
});

await test('06b 管理者が変えた目標が 本人の端末に届き、本人が文字の大きさを変えても 元にもどらない（M-19）', async () => {
  const localGoal = () =>
    userDev.page.evaluate((id) => JSON.parse(localStorage.getItem('hoho.v2') ?? '{}').users?.find((u) => u.id === id)?.dailyGoalSteps ?? null, hanakoId);
  // 画面が もどった・ネットが もどった ときは サーバーの目標を 取りに行く（ふだんは 1分ごと）
  await userDev.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await until(async () => (await localGoal()) === 5500, 15000, '本人の端末に 5,500歩が 届く');
  const pushesBefore = server.calls('hoho_push_changes').length;
  await userDev.go('me-text-size');
  await userDev.page.getByRole('radio', { name: /^とても大きい/ }).click();
  await userDev.btn('この大きさにする').click();
  await userDev.waitHash('me');
  await until(
    () => server.calls('hoho_push_changes').slice(pushesBefore).find((c) => c.args.p_changes.some((x) => x.type === 'profile' && x.profile.textSize === 'xlarge')),
    25000,
    '文字の大きさの 変更が 届く',
  );
  const sent = server.calls('hoho_push_changes').slice(pushesBefore).flatMap((c) => c.args.p_changes).find((x) => x.type === 'profile');
  assert(!('dailyGoalSteps' in sent.profile), 'プロフィールの変更に 目標が 入っている');
  assert(server.users.get(hanakoId)?.profile.dailyGoalSteps === 5500, 'サーバーの目標が 元にもどった');
  assert((await localGoal()) === 5500, '本人の端末の目標が 元にもどった');
});

await test('06c 目標を 上げても、過ぎた日の「達成」は 残る（M-09）', async () => {
  const u = server.users.get(hanakoId);
  u.days.set(ymd(1), new Map([['dev-hanako', 3500]]));
  u.days.set(ymd(2), new Map([['dev-hanako', 2000]]));
  u.goals = new Map([[ymd(5), 3000], [ymd(), 5500]]);
  await pcAdmin.page.reload();
  const row = (n) => pcAdmin.page.getByRole('row').nth(n);
  await pcAdmin.page.getByRole('table').waitFor({ state: 'visible' });
  // 7日分の 表：いちばん下が 今日
  await row(7).getByText('あと 3,155歩').waitFor({ state: 'visible' });
  await row(6).getByText('達成').waitFor({ state: 'visible' });
  await row(5).getByText('あと 1,000歩').waitFor({ state: 'visible' });
});

const metaDialog = pcAdmin.page.getByRole('dialog', { name: '利用者の情報を変える' });

await test('06d 施設スタッフが 担当・介護レベル・よみがなを 変えると、サーバーに残る（H-01）', async () => {
  const u = server.users.get(hanakoId);
  await pcAdmin.btn('情報を変える').click();
  await metaDialog.getByRole('option', { name: '木村 和也' }).waitFor({ state: 'attached' });
  assert((await metaDialog.getByLabel('担当ケアマネージャー').locator('option').allTextContents()).join('/') === 'なし/佐藤 恵子/木村 和也', '担当に えらべる方が ちがう');
  await metaDialog.getByLabel('よみがな').fill(' やまだ はなこ ');
  await metaDialog.getByLabel('介護レベル').selectOption('要支援1');
  await metaDialog.getByLabel('担当ケアマネージャー').selectOption({ label: '木村 和也' });
  await metaDialog.getByRole('button', { name: 'この内容にする', exact: true }).click();
  await metaDialog.waitFor({ state: 'detached' });
  await pcAdmin.page.getByText('歳・要支援1・担当ケアマネージャー：木村 和也').waitFor({ state: 'visible' });
  assert(u.kana === 'やまだ はなこ' && u.careLevel === '要支援1' && u.careManagerId === 'cm-kimura-0207', `サーバーに 残っていない（${u.kana}・${u.careLevel}・${u.careManagerId}）`);
});

await test('06e 担当の 変更：通信できないときは 入れた内容を のこして 知らせ、もう一度 押すと 保存できる', async () => {
  const u = server.users.get(hanakoId);
  await pcAdmin.btn('情報を変える').click();
  await metaDialog.getByRole('option', { name: '佐藤 恵子' }).waitFor({ state: 'attached' });
  await metaDialog.getByLabel('担当ケアマネージャー').selectOption({ label: '佐藤 恵子' });
  server.state.down = true;
  try {
    await metaDialog.getByRole('button', { name: 'この内容にする', exact: true }).click();
    await metaDialog.getByRole('alert').getByText('通信できません').waitFor({ state: 'visible' });
  } finally {
    server.state.down = false;
  }
  assert(u.careManagerId === 'cm-kimura-0207', '通信できないのに 変わっている');
  await metaDialog.getByRole('button', { name: 'この内容にする', exact: true }).click();
  await metaDialog.waitFor({ state: 'detached' });
  await pcAdmin.page.getByText('担当ケアマネージャー：佐藤 恵子').waitFor({ state: 'visible' });
  assert(u.careManagerId === 'cm-sato-0412' && u.kana === 'やまだ はなこ' && u.careLevel === '要支援1', 'ほかの項目が 変わっている');
});

await test('06f 時間帯の 設定が ちがう パソコンでも、サーバーの「今日」の 歩数が 出る（M-09）', async () => {
  // どの時刻に 流しても、どちらかの 時間帯では 日本と 日付が ちがう
  for (const zone of ['Pacific/Pago_Pago', 'Pacific/Kiritimati']) {
    const away = await newDevice({ width: 1280, height: 800 }, zone);
    await away.page.goto(BASE);
    await away.go('admin-pc-login');
    await away.page.locator('#admin-pc-id').fill('temari-tamura01');
    await away.page.locator('#admin-pc-password').fill('staff-pass');
    await away.btn('ログイン').click();
    await away.waitHash('admin-pc-list');
    await away.page.getByText('2,345').first().waitFor({ state: 'visible' });
    await away.page.getByRole('link', { name: '山田 花子', exact: true }).click();
    await away.page.getByRole('region', { name: '本日の歩数' }).getByText('2,345 歩').waitFor({ state: 'visible' });
    const [, month, day] = ymd().split('-').map(Number);
    await away.page.getByRole('rowheader', { name: new RegExp(`^${month}月${day}日.*今日$`) }).waitFor({ state: 'visible' });
    await away.btn('ログアウト').click();
    await away.waitHash('admin-pc-login');
    await away.context.close();
  }
});

const phoneAdmin = await newDevice({ width: 390, height: 844 });

await test('07 ケアマネージャー（スマホ版）：担当利用者のみ表示され、ログアウトでセッションが失効する', async () => {
  await phoneAdmin.page.goto(BASE);
  await phoneAdmin.go('admin-login');
  await phoneAdmin.page.locator('#admin-phone-id').fill('cm-sato-0412');
  await phoneAdmin.page.locator('#admin-phone-password').fill('cm-pass');
  await phoneAdmin.btn('ログイン').click();
  await phoneAdmin.waitHash('admin-list');
  await phoneAdmin.page.getByRole('button', { name: /^山田 花子 79歳/ }).waitFor({ state: 'visible' });
  assert((await phoneAdmin.page.getByRole('button', { name: /^他担当 三郎/ }).count()) === 0, '他担当の利用者が見えている');

  await phoneAdmin.page.getByRole('button', { name: /^山田 花子 79歳/ }).click();
  await phoneAdmin.waitHash('admin-user');
  await phoneAdmin.page.getByRole('heading', { name: '山田 花子 さん' }).waitFor({ state: 'visible' });
  // 担当などを 変えられるのは 施設のスタッフだけ（H-01）
  assert((await phoneAdmin.btn('変更する').count()) === 1 && (await phoneAdmin.btn('情報を変える').count()) === 0, 'ケアマネージャーに 担当の変更が 出ている');
  await phoneAdmin.btn('一覧').click();
  await phoneAdmin.waitHash('admin-list');
  await phoneAdmin.btn('ログアウト').click();
  await phoneAdmin.waitHash('admin-login');
  assert(server.adminSessions.size === 1, `ログアウトしたセッションが残っている（残り ${server.adminSessions.size}）`);
});

await test('08 利用者が共有をやめると、一覧から消えて測定結果も見られなくなる（N-14）', async () => {
  await userDev.go('me-share');
  // 担当の名前が まだ 届いていない間は、見本の名前を あてない（H-01）
  assert((await userDev.page.locator('main').getByText('佐藤').count()) === 0, '届いていない 担当の名前が 出ている');
  // 施設・ケアマネの両方を停止（最初にある「見せるのを やめる」を2回）
  for (let i = 0; i < 2; i += 1) {
    await userDev.btn('見せるのを やめる').first().click();
    await userDev.page.getByRole('dialog', { name: '見せるのをやめる確認' }).getByRole('button', { name: '見せるのを やめる', exact: true }).click();
    await userDev.page.getByRole('dialog', { name: '見せるのをやめる確認' }).waitFor({ state: 'detached' });
  }
  await until(() => server.users.get(hanakoId)?.shares.get('facility')?.agreed === false, 20000, '共有停止がサーバーに届く');

  // PC管理者が測定結果を見ようとすると「見られません」になり、一覧からも消える
  await pcAdmin.page.reload();
  await pcAdmin.page.getByText('この方の記録は 見られません').waitFor({ state: 'visible' });
  await pcAdmin.page.getByRole('link', { name: '利用者の一覧', exact: true }).first().click();
  await pcAdmin.waitHash('admin-pc-list');
  await pcAdmin.page.getByText('見られる利用者は まだいません').waitFor({ state: 'visible' });
});

await test('09 サーバー呼び出しはすべて公開キーのみで、画面のエラー・警告も出ていない', async () => {
  assert(server.log.length > 0, 'RPC呼び出しがない');
  for (const c of server.log) {
    assert(c.headers.apikey === KEY, `${c.name} に公開キーがない`);
    assert(!c.headers.authorization, `${c.name} に Authorization がついている`);
  }
  const unexpected = [...hosts].filter((h) => h !== `127.0.0.1:${PORT}` && h !== 'hoho-e2e.invalid' && !/(^|\.)fonts\.(googleapis|gstatic)\.com$/.test(h));
  assert(unexpected.length === 0, `想定外のホストに接続：${unexpected.join(', ')}`);
  const filtered = problems.filter((p) => !/favicon\.ico|fonts\.(googleapis|gstatic)|hoho-e2e\.invalid|Failed to load resource|ERR_FAILED/i.test(p));
  assert(filtered.length === 0, filtered.slice(0, 3).join(' / '));
});

await userDev.context.close();
await pcAdmin.context.close();
await phoneAdmin.context.close();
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

// おだい・広告・特典・歩く力の 記録の、サーバーに つながる 設定での 動作テスト（S-10・S-11・S-13・S-14）。
// 使い方：`npm run e2e:content`（このテストが 自分で 開発サーバーを mode=e2e-sync で 起動する。本物の サーバーには つながない）
// にせの サーバーの 中身は、本物と 同じ SQL（supabase/migrations）を メモリ上の Postgres で 動かす。
// 画面と SQL の 食いちがい（引数の 名前・返事の 形）も ここで 見つかる。

import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { openDb } from '../supabase/tests/harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.CONTENT_SYNC_PORT || 5282);
const BASE = `http://127.0.0.1:${PORT}/`;
const FAKE = 'https://hoho-e2e.invalid';
const TIMEOUT = 8000;
const FACILITY = 'temari-01';
const OPERATOR = { id: 'unei-e2e', password: 'mihon-no-aikotoba-1' };
const STAFF = { id: 'staff-e2e', password: 'mihon-no-aikotoba-2' };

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
/** 日本の 今日から offset日（サーバーは 日本の 日付で 期間を 見る） */
const jstDay = (offset = 0) => new Date(Date.now() + 9 * 3600_000 + offset * 86400_000).toISOString().slice(0, 10);

// ---------- にせの サーバー（中身は 本物の SQL） ----------

const sql = await openDb();
await sql.db.query('select hoho.upsert_operator_account($1, $2, $3)', [OPERATOR.id, OPERATOR.password, '見本 運営者']);
await sql.db.query('select hoho.upsert_admin_account($1, $2, $3, $4, $5, $6)', [STAFF.id, STAFF.password, '見本 スタッフ', 'staff', '見本の 施設', FACILITY]);

const log = [];
/** down：つながらない／lost：この 関数は 動くが、返事が とどかない（1回だけ） */
const state = { down: false, lost: null };
// データベースの 接続は 1本なので、1つずつ 順に 流す
let queue = Promise.resolve();
const call = (name, args) => {
  const job = queue.then(() => sql.rpc(name, args));
  queue = job.catch(() => {});
  return job;
};
const rows = (text, params) => {
  const job = queue.then(() => sql.rows(text, params));
  queue = job.catch(() => {});
  return job;
};

const vite = spawn(process.execPath, [path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), '--host', '127.0.0.1', '--mode', 'e2e-sync', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
let viteOut = '';
vite.stdout.on('data', (d) => (viteOut += d));
vite.stderr.on('data', (d) => (viteOut += d));
process.on('exit', () => vite.kill());
await until(
  async () => {
    if (vite.exitCode !== null) throw new Error(`開発サーバーが 起動しませんでした：${viteOut.slice(-400)}`);
    return fetch(BASE).then((r) => r.ok, () => false);
  },
  30_000,
  '開発サーバーの 起動',
);

const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL || 'chrome' });
const results = [];
const problems = [];
const hosts = new Set();

async function newDevice(viewport) {
  const context = await browser.newContext({ viewport });
  await context.route(`${FAKE}/**`, async (route) => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const name = new URL(req.url()).pathname.split('/').pop();
    if (state.down) return route.abort('failed');
    const args = JSON.parse(req.postData() || '{}');
    log.push({ name, args });
    try {
      const reply = await call(name, args);
      if (state.lost === name) {
        state.lost = null;
        return await route.abort('failed');
      }
      return await route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(reply) });
    } catch (e) {
      problems.push(`${name}: ${e.message}`);
      return route.fulfill({ status: 500, headers: cors, body: '{}' }).catch(() => {});
    }
  });
  context.on('request', (req) => hosts.add(new URL(req.url()).host));
  const page = await context.newPage();
  page.setDefaultTimeout(TIMEOUT);
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') problems.push(`console.${m.type()}: ${m.text()}`);
  });
  await page.goto(BASE);
  const waitHash = (id) => page.waitForFunction((h) => location.hash === `#${h}`, id);
  return {
    context,
    page,
    waitHash,
    go: async (id) => {
      await page.evaluate((h) => (location.hash = h), id);
      await waitHash(id);
    },
    btn: (name) => page.getByRole('button', { name, exact: true }),
    btnLike: (name) => page.getByRole('button', { name }),
    field: (name) => page.getByLabel(name, { exact: true }),
    dialog: (name) => page.getByRole('dialog', { name }),
    sees: (text) =>
      page
        .getByText(text)
        .first()
        .waitFor({ state: 'visible' })
        .catch(() => {
          throw new Error(`見つからない：${text}`);
        }),
  };
}

/** 登録して 歩いた 利用者の 端末。サーバーに 歩数と ポイントが とどくまで 待つ */
async function newWalker(name) {
  const device = await newDevice({ width: 1440, height: 900 });
  const draft = {
    name,
    birthday: { year: 1947, month: 5, day: 3 },
    letter: 'H',
    nickname: 'はなこ',
    gender: 'female',
    heightCm: 152,
    weightKg: 50,
    dailyGoalSteps: 5000,
    shareConsent: { agreed: true, decidedAt: new Date().toISOString() },
  };
  await device.page.evaluate((d) => localStorage.setItem('hoho.registrationDraft', JSON.stringify(d)), draft);
  await device.page.reload();
  await device.go('register-permission');
  await device.btn('つぎへ').click();
  await device.waitHash('register-ready');
  await device.go('home');
  await device.btnLike(/^2,345歩 歩いて 止まったことにする/).click();
  await device.waitHash('adventure-result');
  const [user] = await until(async () => {
    const found = await rows('select u.id, g.points from hoho.app_users u join hoho.game_records g on g.user_id = u.id where u.name = $1 and g.points > 0', [name]);
    return found.length > 0 && found;
  }, 20_000, '歩いた 記録が サーバーに とどく');
  return { ...device, id: user.id, points: Number(user.points) };
}

async function login(device, account, route) {
  await device.go('admin-pc-login');
  await device.page.locator('#admin-pc-id').fill(account.id);
  await device.page.locator('#admin-pc-password').fill(account.password);
  await device.btn('ログイン').click();
  await device.waitHash(route);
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

console.log('おだい・広告・特典・歩く力の記録（サーバー連携）');

const hanako = await newWalker('山田 花子');
const taro = await newWalker('海野 太郎');
const operator = await newDevice({ width: 1440, height: 1000 });
const AD_FRAME = 'お店からの お知らせ（広告）';
const balance = (device) =>
  device.page.evaluate(async () => {
    const s = await import('/src/lib/store.ts');
    const p = await import('/src/lib/play.ts');
    return p.pointBalance(s.findUser(s.getStore().sessionUserId));
  });
/** 5分 待たずに いまの 一覧を 取りなおす */
const refresh = (device) =>
  device.page.evaluate(async () => {
    const s = await import('/src/lib/store.ts');
    const c = await import('/src/lib/contentStore.ts');
    await c.loadUserContents(s.getStore().sessionUserId, true);
  });
const redemptions = () => rows('select user_id, used_at from hoho.coupon_redemptions');

await test('01 まだ 何も 登録が 無いとき：ホームに 広告の 枠が 無く、特典は「ありません」', async () => {
  await hanako.go('treasure-coupons');
  await hanako.sees('いま 出ている 特典は ありません');
  await hanako.go('home');
  await hanako.page.getByLabel('今日の歩数').waitFor({ state: 'visible' });
  assert((await hanako.page.getByText(AD_FRAME).count()) === 0, '広告が 無いのに 枠が ある');
});

await test('02 運営者：ログインすると 登録の 画面が 開き、広告を 下書き → 公開 できる。公開するまで 利用者には とどかない', async () => {
  await login(operator, OPERATOR, 'admin-pc-contents');
  await operator.sees('まだ ありません。上の ボタンから 作れます');
  await operator.btn('＋ 広告を 作る').click();
  await operator.field('題').fill('冬の 花');
  await operator.field('説明').fill('玄関に 1本 いかがですか');
  await operator.field('お店の 名前').fill('見本の 花屋');
  await operator.btn('下書きに のこして 確かめる').click();
  await operator.sees('見え方を 確かめる');
  await refresh(hanako);
  assert((await hanako.page.getByText('冬の 花').count()) === 0, '下書きが 利用者に とどいた');
  await operator.btn('公開する').click();
  await operator.dialog('公開の 確認').getByRole('button', { name: '公開する', exact: true }).click();
  await operator.sees(/「冬の 花」を 公開しました/);
  await refresh(hanako);
  await hanako.sees('冬の 花');
});

await test('03 運営者は 利用者の 一覧を 読まない。サーバーに 直接 聞いても ことわられる', async () => {
  const token = log.find((c) => c.name === 'hoho_content_admin_list').args.p_token;
  assert(!log.some((c) => c.name === 'hoho_admin_list_users'), '運営者の 画面が 利用者の 一覧を 読んだ');
  const list = await call('hoho_admin_list_users', { p_token: token });
  assert((list.users ?? []).length === 0, `運営者に 利用者が 見えた：${JSON.stringify(list).slice(0, 120)}`);
  const one = await call('hoho_admin_get_user', { p_token: token, p_user_id: hanako.id });
  assert(one.status !== 'ok', '運営者に 測定結果が 見えた');
  const walk = await call('hoho_walktest_staff_list', { p_token: token, p_user_id: hanako.id });
  assert(walk.status === 'forbidden', '運営者に 歩く力の 記録が 見えた');
});

await test('04 特典：返事が とどかず もう一度 押しても 交換は 1回。ポイントも 1回分だけ へる', async () => {
  await operator.btn('＋ 特典を 作る').click();
  await operator.field('題').fill('お茶 1ぱい');
  await operator.field('説明').fill('お店で 休んで いけます');
  await operator.field('お店の 名前').fill('見本の 喫茶店');
  await operator.field('交換に いる ポイント').fill('10');
  await operator.field('数の 限り（人）').fill('1');
  await operator.btn('下書きに のこして 確かめる').click();
  await operator.btn('公開する').click();
  await operator.dialog('公開の 確認').getByRole('button', { name: '公開する', exact: true }).click();
  await operator.sees(/「お茶 1ぱい」を 公開しました/);
  await refresh(hanako);
  await refresh(taro);
  await taro.go('treasure-coupons');
  await taro.btnLike(/^お茶 1ぱい/).click();

  const before = await balance(hanako);
  await hanako.go('treasure-coupons');
  await hanako.btnLike(/^お茶 1ぱい/).click();
  state.lost = 'hoho_coupon_redeem';
  await hanako.btn('ポイントと 交換する').click();
  await hanako.btn('交換する').click();
  await hanako.sees(/いま つながりません/);
  assert((await redemptions()).length === 1, 'サーバーでは 交換が すんでいる はず');
  await hanako.btn('ポイントと 交換する').click();
  await hanako.btn('交換する').click();
  await hanako.sees(/^\d{4}$/);
  assert((await redemptions()).length === 1, '二重に 交換した');
  assert((await balance(hanako)) === before - 10, `ポイントが ${before} → ${await balance(hanako)}`);
});

await test('05 特典：最後の 1つが 先に 出たら、見ていた 人には「おわりました」。ポイントは へらない', async () => {
  const before = await balance(taro);
  await taro.btn('ポイントと 交換する').click();
  await taro.btn('交換する').click();
  await taro.sees('この特典は おわりました。ポイントは へっていません');
  assert((await balance(taro)) === before, 'ポイントが へった');
  assert((await redemptions()).length === 1, '数の 限りを こえた');
});

await test('06 特典：電波が 無くても 交換ずみの 特典は 見せられる。使うのは つながってから', async () => {
  state.down = true;
  try {
    await hanako.page.reload();
    await hanako.go('treasure-coupons');
    await hanako.sees(/いま つながりません。交換した 特典は 見せられます/);
    await hanako.btnLike(/^お茶 1ぱい/).click();
    await hanako.sees(/^\d{4}$/);
    await hanako.btn('お店で 使う').click();
    await hanako.btn('いま 使う').click();
    await hanako.sees(/いま つながりません/);
  } finally {
    state.down = false;
  }
  await hanako.btn('お店で 使う').click();
  await hanako.btn('いま 使う').click();
  await hanako.sees('使いました');
  assert((await redemptions())[0].used_at !== null, 'サーバーに「使いました」が 残っていない');
});

await test('07 おだい：公開すると 季節の おだいに 出る。広告を 止めると ホームから 消える', async () => {
  const token = log.findLast((c) => c.name === 'hoho_content_admin_list').args.p_token;
  const id = randomUUID();
  const body = { title: '商店街の 日', text: '買いものの ついでに', goal: 'steps', count: 1000, points: 30, item: null, startsOn: jstDay(-1), endsOn: jstDay(3), sample: true };
  assert((await call('hoho_content_admin_save', { p_token: token, p_id: id, p_kind: 'quest', p_body: body, p_rev: 0 })).status === 'ok', 'おだいを 登録できない');
  await refresh(hanako);
  await hanako.go('together-quests');
  assert((await hanako.page.locator(`[data-quest="${id}"]`).count()) === 0, '下書きの おだいが 出た');
  await call('hoho_content_admin_publish', { p_token: token, p_id: id, p_rev: 1 });
  await refresh(hanako);
  await hanako.page.locator(`[data-quest="${id}"]`).waitFor({ state: 'visible' });

  await operator.btn('最新にする').click();
  await operator.btn('冬の 花を 止める').click();
  await operator.btn('公開を 止める').click();
  await operator.sees(/「冬の 花」を 止めました/);
  await refresh(hanako);
  await hanako.go('home');
  await hanako.page.getByLabel('今日の歩数').waitFor({ state: 'visible' });
  assert((await hanako.page.getByText(AD_FRAME).count()) === 0, '止めた 広告が 出ている');
});

const staff = await newDevice({ width: 1440, height: 1000 });
await test('08 歩く力：スタッフが 入れると 本人の 画面に 出る。返事が とどかず もう一度 押しても 1件', async () => {
  await login(staff, STAFF, 'admin-pc-list');
  await staff.go('admin-pc-walktest');
  await staff.btnLike(/^山田 花子/).click();
  await staff.field('5メートルを 歩いた 秒数').fill('6.2');
  state.lost = 'hoho_walktest_staff_save';
  await staff.btn('山田 花子さんの 記録を のこす').click();
  await staff.sees(/通信できません/);
  await staff.btn('山田 花子さんの 記録を のこす').click();
  await staff.sees(/記録を のこしました/);
  assert((await rows('select 1 from hoho.walk_tests where removed_at is null')).length === 1, '二重に のこった');
  await hanako.go('records-walktest');
  await hanako.sees('6.2秒');
});

await test('09 歩く力：本人が 共有を やめると、開いていた スタッフの 画面でも 直せず、記録が 消える', async () => {
  await hanako.page.evaluate(async () => {
    const s = await import('/src/lib/store.ts');
    s.setShare(s.getStore().sessionUserId, 'facility', false);
  });
  await until(async () => (await rows("select 1 from hoho.share_consents where user_id = $1 and target = 'facility' and agreed = false", [hanako.id])).length === 1, 20_000, '共有の 停止が サーバーに とどく');
  await staff.btnLike(/の 記録を 直す$/).click();
  await staff.field('5メートルを 歩いた 秒数').fill('9.9');
  await staff.btn('山田 花子さんの 記録を 直す').click();
  await staff.sees(/この方の 記録は あつかえません/);
  assert((await staff.page.getByText('6.2秒').count()) === 0, '記録が 画面に 残っている');
  await hanako.go('records');
  await hanako.go('records-walktest');
  await hanako.sees('6.2秒');
});

await test('10 よその サーバーに つながず、画面の エラー・警告も 出ていない', async () => {
  const strange = [...hosts].filter((h) => h !== `127.0.0.1:${PORT}` && h !== new URL(FAKE).host);
  assert(strange.length === 0, `よそに つないだ：${strange.join(', ')}`);
  const real = problems.filter((p) => !/favicon\.ico|Failed to load resource|ERR_FAILED/i.test(p));
  assert(real.length === 0, real.slice(0, 3).join(' / '));
});

await browser.close();
vite.kill();
await sql.close();

const ng = results.filter((r) => !r.ok);
console.log(`\n${results.length - ng.length}/${results.length} 件が通りました`);
if (ng.length) {
  console.log('通らなかったもの：');
  for (const r of ng) console.log(`  - ${r.name}: ${r.why}`);
}
process.exit(ng.length ? 1 : 0);

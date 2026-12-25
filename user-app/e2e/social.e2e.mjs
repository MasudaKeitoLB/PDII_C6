// ともだち・いっしょに歩く会・ありがとうの、サーバーに つながる 設定での 動作テスト。2台の 端末を 実際に 押して 確かめる。
// 使い方：`npm run e2e:social`（このテストが 自分で 開発サーバーを mode=e2e-sync で 起動する。接続先は にせの https://hoho-e2e.invalid）。
// サーバーの 返事は、メモリ上の Postgres（PGlite）に 本物の マイグレーションを 流した ものが 返す。本物の Supabase には つながない。
// ブラウザは入っている Chrome を使う（E2E_CHANNEL=msedge で Edge）。SHOTS=フォルダ で 画面の 写真を 残す

import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { openDb } from '../supabase/tests/harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.SOCIAL_PORT || 5183);
const BASE = `http://127.0.0.1:${PORT}/`;
const FAKE = 'https://hoho-e2e.invalid';
const KEY = 'sb_publishable_e2e';
const TIMEOUT = 8000;
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

// ---------- サーバー（PGlite） ----------

const sql = await openDb();
const state = { down: false, missing: false, slow: 0 };
const log = [];
/** 接続は 1つなので、呼ばれた 順に 1つずつ 流す */
let line = Promise.resolve();
const callSql = (name, args) => {
  const next = line.then(() => sql.rpc(name, args));
  line = next.catch(() => undefined);
  return next;
};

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
for (let i = 0; ; i += 1) {
  try {
    if ((await fetch(BASE)).ok) break;
  } catch {
    // まだ 起動していない
  }
  if (i >= 100) throw new Error(`開発サーバーが 起動しない：${viteOut.slice(-400)}`);
  await sleep(300);
}

const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL || 'chrome' });
const results = [];
const problems = [];
const hosts = new Set();

/** 別の端末として 使う スマホ（保存領域が べつの ブラウザ）。サーバーを 取りつける */
async function newDevice() {
  const context = await browser.newContext({ viewport: { width: 390, height: 664 }, hasTouch: true });
  await context.route(/fonts\.(googleapis|gstatic)\.com/, (route) =>
    route.fulfill({ status: 200, contentType: route.request().url().includes('googleapis') ? 'text/css' : 'font/woff2', body: '' }),
  );
  await context.route(`${FAKE}/**`, async (route) => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const name = new URL(req.url()).pathname.split('/').pop();
    const entry = { name, headers: req.headers(), reply: null };
    log.push(entry);
    if (state.down) return route.abort('failed');
    const json = (status, body) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    // まだ SQL を 流していない サーバー（Supabase は 404 を 返す）
    if (state.missing && name.startsWith('hoho_social_')) return json(404, { code: 'PGRST202' });
    if (state.slow) await sleep(state.slow);
    try {
      entry.reply = await callSql(name, JSON.parse(req.postData() || '{}'));
      return await json(200, entry.reply);
    } catch (e) {
      problems.push(`SQL ${name}: ${e.message}`);
      return json(500, {});
    }
  });
  context.on('request', (req) => hosts.add(new URL(req.url()).host));
  const page = await context.newPage();
  page.setDefaultTimeout(TIMEOUT);
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') problems.push(`console.${m.type()}: ${m.text()} ${m.location().url ?? ''}`);
  });
  const dev = {
    page,
    go: async (id) => {
      await page.evaluate((h) => (location.hash = h), id);
      await page.waitForFunction((h) => location.hash === `#${h}`, id);
    },
    /** 画面を 開きなおす（受けとりなおす） */
    reopen: async (id) => {
      await dev.go('home');
      await dev.go(id);
    },
    waitHash: (id) => page.waitForFunction((h) => location.hash === `#${h}`, id),
    btn: (name) => page.getByRole('button', typeof name === 'string' ? { name, exact: true } : { name }),
    heading: (name) => page.getByRole('heading', typeof name === 'string' ? { name, exact: true } : { name }),
    see: (target, msg) =>
      (typeof target === 'string' || target instanceof RegExp ? page.getByText(target) : target)
        .first()
        .waitFor({ state: 'visible' })
        .catch(() => {
          throw new Error(`見つからない：${msg ?? target}`);
        }),
    type: async (code) => {
      for (const d of code) await page.getByRole('group', { name: '数字' }).getByRole('button', { name: d, exact: true }).click();
    },
    code: async () => (await page.locator('main p[aria-label]').first().getAttribute('aria-label')).replaceAll(' ', ''),
    shot: async (name) => {
      if (!SHOTS) return;
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${SHOTS}/${name}.png` });
    },
  };
  await page.goto(BASE);
  await page.waitForFunction(() => location.hash !== '' || document.querySelector('main'));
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

/** サーバーに いる人で 端末に 入る（ログインの 画面は sync.e2e.mjs で 確かめているので、その 中身だけを 呼ぶ） */
async function enter(dev, person) {
  const [year, month, day] = person.birthday.split('-').map(Number);
  const reply = await dev.page.evaluate(
    async (c) => (await import('/src/lib/sync.ts')).loginOnServer(c),
    { name: person.name, birthday: { year, month, day }, letter: 'H' },
  );
  assert(reply.status === 'ok', `ログインの 返事が ${reply.status}`);
  await dev.go('home');
}
const newPerson = async (name, nickname, birthday) => {
  const p = await sql.register({ name, nickname, birthday });
  return { ...p, name, nickname, birthday };
};
const act = (p, name, args = {}) => callSql(`hoho_social_${name}`, { p_token: p.token, ...args });

const hanako = await newPerson('山田 花子', 'はなこ', '1947-05-03');
const tomi = await newPerson('佐藤 富子', 'とみこ', '1950-02-11');
const shige = await newPerson('鈴木 茂', 'しげる', '1944-09-20');
const A = await newDevice();
const B = await newDevice();
let codeA = '';

console.log('ともだち・歩く会・ありがとう（サーバーに つながる 設定）');

await test('01 サーバーの 人で 入ると 見本の 相手は 出ない。番号を 作って 見せられる', async () => {
  await enter(A, hanako);
  await enter(B, tomi);
  state.slow = 700;
  await A.go('together-friends');
  await A.see('読んでいます…', '読みこみ中の 画面');
  await A.shot('01-loading');
  state.slow = 0;
  await A.btn('ともだち番号を 作る').click();
  await A.btn('番号を 見せる').click();
  codeA = await A.code();
  assert(/^\d{9}$/.test(codeA), `番号が 9けたでない：${codeA}`);
  await A.btn('おわる').click();
  await A.see('番号を 教え合うと、ここに ならびます');
  assert((await A.page.getByText('見本の 相手です').count()) === 0, 'つながる設定なのに 見本の 札が ある');
});

await test('02 番号を 入れて 申しこむと 相手に とどき、相手が「つながる」を 押すと 2人の 一覧に 出る', async () => {
  await B.go('together-friends');
  await B.btn('ともだち番号を 作る').click();
  await B.btn('番号を 入れる').click();
  await B.type(codeA);
  await B.btn('申しこむ').click();
  await B.see(B.heading('送りました'), '送りました');
  await B.btn('おわる').click();
  assert((await B.btn(/^はなこ/).count()) === 0, '承知の 前に 一覧に 出ている');
  await A.reopen('together');
  await A.see(A.btn(/^ともだち.*申しこみが 1件/), '入口の しるし');
  await A.btn(/^ともだち/).click();
  await A.btn(/^とみこ/).click();
  await A.btn('つながる').click();
  await A.see('とみこさんと ともだちに なりました');
  await A.btn('おわる').click();
  await B.reopen('together-friends');
  await B.see(B.btn(/^はなこ.*レベル/), '申しこんだ人の 一覧');
});

await test('03 いない番号に 申しこんでも、いる番号と 同じ 画面に なる', async () => {
  const none = await B.page.evaluate(async () => (await import('/src/lib/socialRules.ts')).codeFrom('99999999', 'friend'));
  await B.btn('番号を 入れる').click();
  await B.type(none);
  await B.btn('申しこむ').click();
  await B.see(B.heading('送りました'), '送りました');
  await B.see(/番号の人が いないときや/);
  await B.btn('おわる').click();
});

await test('04 ありがとうを 送ると 相手の 入口に しるしが 出て、ことばと 呼び名だけが とどく', async () => {
  await B.go('together-thanks');
  await B.btn('ありがとうを 送る').click();
  await B.btn(/^はなこ/).click();
  await B.page.getByRole('radio', { name: 'うれしいです' }).click();
  await B.btn('送る').click();
  await B.see('はなこさんに 送りました');
  await A.reopen('together');
  await A.see(A.btn(/^ありがとう.*あたらしく 1つ/), '入口の しるし');
  await A.btn(/^ありがとう/).click();
  await A.see(A.btn(/とみこさんから.*うれしいです/s), 'とどいた ことば');
});

await test('05 歩く会：1人が 作り、番号で 2人が 入る。3人 そろうと 合計が 出て、できた てまりを それぞれが 喜べる', async () => {
  await A.go('together-community');
  await A.btn('新しく 作る').click();
  await A.page.getByRole('radio', { name: 'さくらの会' }).click();
  await A.btn('つぎへ').click();
  await A.btn('つぎへ').click();
  await A.page.getByRole('radio', { name: '番号を 知る人だけ' }).click();
  await A.btn('つぎへ').click();
  await A.btn('作って 入る').click();
  await A.see('あと 2人で はじまります');
  await A.btn('会の 番号を 見せる').click();
  const club = await A.code();
  await A.btn('おわる').click();

  await B.go('together-community');
  await B.btn('会を さがす').click();
  await B.see('いま 入れる会は ありません', '番号の 人だけの 会は さがしても 出ない');
  await B.btn('戻る').click();
  await B.btn('番号で 入る').click();
  await B.type(club);
  await B.btn('つぎへ').click();
  await B.see(B.heading('さくらの会に 入りますか？'), '入る前の 確かめ');
  await B.see('ひとりずつの 歩数', '見えないもの');
  await B.btn('入る').click();
  await B.see('あと 1人で はじまります');
  assert((await act(shige, 'club_join', { p_number: club })).status === 'ok', '3人めが 入れない');
  // 3日 たって、きのうまでに それぞれが 歩いた ことに する
  for (const [p, steps] of [[hanako, 21_111], [tomi, 17_222], [shige, 14_333]]) {
    await sql.db.query('update hoho.club_members set joined_on = hoho.tokyo_today() - 3 where user_id = $1', [p.id]);
    await sql.db.query('insert into hoho.daily_records (user_id, day, device_id, steps, recorded_at) values ($1, hoho.tokyo_today() - 1, $2, $3, now())', [p.id, p.deviceId, steps]);
  }
  await A.reopen('together');
  await A.see(A.btn(/^いっしょに 歩く会.*てまり 1つ 完成/), '入口の しるし');
  await A.btn(/^いっしょに 歩く会/).click();
  await A.see(A.heading('てまりが できました'), 'お祝い');
  await A.btn('つぎの てまりへ').click();
  await A.see('できた てまり 1つ');
  await A.btn(/^なかま.*3人/).click();
  const members = await A.page.locator('main').innerText();
  assert(/とみこ/.test(members) && /しげる/.test(members), 'なかまが 出ない');
  assert(!/17,222|14,333|歩/.test(members.replace('歩く会', '')), `ひとりずつの 歩数が 出ている：${members}`);
  await B.reopen('together-community');
  await B.see(B.heading('てまりが できました'), 'もう 1人の お祝い');
  await B.btn('つぎの てまりへ').click();
});

await test('06 受け取らないように しても 相手の 画面は かわらず、ありがとうは とどかない', async () => {
  await A.reopen('together-friends');
  await A.btn(/^とみこ/).click();
  await A.btn('もう 受け取らない').click();
  await A.btn('受け取らない').click();
  await A.see('とみこさんには 知らせていません');
  await A.btn('おわる').click();
  assert((await A.btn(/^とみこ/).count()) === 0, '受け取らない人が 一覧に いる');
  await B.reopen('together-friends');
  await B.see(B.btn(/^はなこ/), '相手の 一覧に 残っている');
  await B.go('together-thanks');
  await B.btn('ありがとうを 送る').click();
  await B.btn(/^はなこ/).click();
  await B.page.getByRole('radio', { name: 'おめでとう' }).click();
  await B.btn('送る').click();
  await B.see('はなこさんに 送りました');
  await A.reopen('together-thanks');
  assert((await A.btn(/とみこさんから/).count()) === 0, '受け取らない人の ありがとうが とどいた');
});

await test('07 つながらないとき：前の 記録を 見せて 知らせる。送れなかった ことは その場で 分かり、つながると 直る', async () => {
  await B.reopen('together-friends');
  await B.see(B.btn(/^はなこ/), '一覧');
  state.down = true;
  try {
    await B.reopen('together-friends');
    await B.see(/いまは つながりません。前に 受けとった/, '前の 記録の 知らせ');
    await B.see(B.btn(/^はなこ/), '前の 一覧');
    await B.shot('07-offline-kept');
    await B.btn(/^はなこ/).click();
    await B.btn('ありがとうを 送る').click();
    await B.page.getByRole('radio', { name: 'ありがとう' }).click();
    await B.btn('送る').click();
    await B.see('つながりませんでした。もう一度 押してください');
    // 開いたばかりで 前の 記録も ないとき
    await B.page.reload();
    await B.go('together-friends');
    await B.see(B.heading(/いまは\s*つながりません/), '圏外の 画面');
    await B.shot('07-offline-empty');
    await B.go('together');
    await B.see(B.btn(/^ともだち/), '入口は 出る');
    await B.shot('07-offline-together');
    await B.go('together-friends');
  } finally {
    state.down = false;
  }
  await B.btn('もう一度 ためす').click();
  await B.see(B.btn(/^はなこ/), 'つながったあとの 一覧');
});

await test('08 サーバーの 準備が まだのとき（SQL を 流す前）：電波の せいに せず、使えないと 伝える', async () => {
  state.missing = true;
  try {
    await B.page.reload();
    await B.go('together-friends');
    await B.see(B.heading(/いまは\s*使えません/), '使えない 画面');
    await B.shot('08-unavailable');
    await B.btn('もどる').click();
    await B.waitHash('together');
  } finally {
    state.missing = false;
  }
  await B.reopen('together-friends');
  await B.see(B.btn(/^はなこ/), '準備が できたあとの 一覧');
});

await test('09 期限切れ：お名前を 入れなおす 画面が 出て、ログインへ 進める', async () => {
  await sql.db.query("update hoho.user_tokens set expires_at = now() - interval '1 second' where user_id = $1", [tomi.id]);
  await B.reopen('together-thanks');
  await B.see(B.heading(/もう一度\s*お名前を 入れてください/), '期限切れの 画面');
  await B.shot('09-expired');
  await B.btn('お名前を 入れなおす').click();
  await B.waitHash('login-name');
});

await test('10 サーバーの 返事に、本名・誕生日・歩数・利用者の ID が 入らない', async () => {
  const replies = log.filter((c) => c.name.startsWith('hoho_social_') && c.reply);
  assert(replies.length > 20, `返事が 少なすぎる：${replies.length}`);
  const text = JSON.stringify(replies.map((c) => c.reply));
  for (const [what, value] of [
    ...[hanako, tomi, shige].flatMap((p) => [['本名', p.name], ['誕生日', p.birthday], ['利用者の ID', p.id], ['端末の ID', p.deviceId], ['合言葉', p.token]]),
    ...['21111', '17222', '14333'].map((n) => ['ひとりの 歩数', n]),
  ])
    assert(!text.includes(value), `${what}が 返事に 入っている`);
});

await test('11 公開キーだけで 呼び、ほかの サイトには つながない。画面の エラーも 出ていない', async () => {
  for (const c of log) assert(c.headers.apikey === KEY && !c.headers.authorization, `${c.name} の 呼び方が ちがう`);
  const other = [...hosts].filter((h) => h !== `127.0.0.1:${PORT}` && h !== 'hoho-e2e.invalid' && !/(^|\.)fonts\.(googleapis|gstatic)\.com$/.test(h));
  assert(other.length === 0, `ほかの サイトに つないでいる：${other.join(', ')}`);
  const filtered = problems.filter((p) => !/favicon\.ico|fonts\.(googleapis|gstatic)|hoho-e2e\.invalid|Failed to load resource|ERR_FAILED/i.test(p));
  assert(filtered.length === 0, filtered.slice(0, 3).join(' / '));
});

await browser.close();
await line;
await sql.close();
stopVite();
const ng = results.filter((r) => !r.ok);
console.log(`\n${results.length - ng.length}/${results.length} 件が通りました`);
if (ng.length) {
  console.log('通らなかったもの：');
  for (const r of ng) console.log(`  - ${r.name}: ${r.why}`);
  process.exit(1);
}
process.exit(0);

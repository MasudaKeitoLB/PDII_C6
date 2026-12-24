// 通信できない所でも 開けるか（M-08）の 動作テスト：本番用にビルドして、公開先と同じように 下のフォルダ（/hoho-play/）で 配り、
// 一度 開いたあと サーバーを 止めて 開きなおす。新しい版を 出したときに 勝手に 読みなおさないかも 確かめる。
// 使い方：`npm run e2e:offline`（ビルドも 配る役も この中で 立てる。開発サーバーは いらない）。OFFLINE_PORT と その次の番号を 使う。
// サーバー（Supabase）は この中の にせもの。本物には つながない（.env.local に 値があっても 上書きする）。
// ブラウザは入っている Chrome を使う（E2E_CHANNEL=msedge で Edge）。

import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.OFFLINE_PORT || 5182);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const BASE = `${ORIGIN}/hoho-play/`;
const API = `http://127.0.0.1:${PORT + 1}`;
const CHANNEL = process.env.E2E_CHANNEL || 'chrome';
const TIMEOUT = 15_000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const kb = (n) => `${Math.round(n / 1024).toLocaleString()}KB`;

// ---------- ビルド ----------

const work = mkdtempSync(path.join(tmpdir(), 'hoho-offline-'));
const version = (n) => path.join(work, `v${n}`);

console.log('本番用に ビルドしています');
const built = spawnSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', version(1), '--emptyOutDir'], {
  cwd: ROOT,
  env: { ...process.env, VITE_SUPABASE_URL: API, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_e2e', VITE_SUPABASE_ANON_KEY: '' },
  encoding: 'utf8',
});
if (built.status !== 0) {
  console.error(built.stdout, built.stderr);
  process.exit(1);
}

/** 「新しい版を 公開した」を まねる：index.html に しるしを 足し、Service Worker の 一覧の 版も かえる */
function publish(n) {
  cpSync(version(1), version(n), { recursive: true });
  const html = path.join(version(n), 'index.html');
  writeFileSync(html, readFileSync(html, 'utf8').replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n<meta name="hoho-version" content="${n}" />`));
  const sw = path.join(version(n), 'sw.js');
  const source = readFileSync(sw, 'utf8');
  const next = source.replace(/(url:"index\.html",revision:")[^"]+"/, `$1test-v${n}"`);
  assert(next !== source, 'sw.js の index.html の 版が 見つからない');
  writeFileSync(sw, next);
}
publish(2);
publish(3);

// ---------- 配る役（GitHub Pages の かわり）と にせのサーバー ----------

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' };
let current = 1;
/** 配ったもの（実際に 送った 大きさ） */
const sent = [];

const appServer = createServer((req, res) => {
  const { pathname } = new URL(req.url, ORIGIN);
  let file = pathname.startsWith('/hoho-play/') ? pathname.slice('/hoho-play/'.length) || 'index.html' : null;
  let body = null;
  if (file) {
    file = path.join(version(current), path.normalize(file));
    try {
      if (statSync(file).isFile()) body = readFileSync(file);
    } catch {
      body = null;
    }
  }
  if (body === null) {
    res.writeHead(404).end();
    return;
  }
  const headers = { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'max-age=600' };
  // GitHub Pages と 同じく、文字の ファイルは 縮めて 送る
  if (/\.(html|js|css|svg|webmanifest|txt)$/.test(file) && /gzip/.test(req.headers['accept-encoding'] ?? '')) {
    body = gzipSync(body);
    headers['content-encoding'] = 'gzip';
  }
  sent.push({ path: pathname, bytes: body.length });
  res.writeHead(200, headers).end(body);
});

const rpcCalls = [];
const apiServer = createServer((req, res) => {
  const cors = { 'access-control-allow-origin': ORIGIN, 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors).end();
    return;
  }
  rpcCalls.push(req.url);
  res.writeHead(200, { ...cors, 'content-type': 'application/json' }).end(JSON.stringify({ status: 'ok', received_at: new Date().toISOString() }));
});

const listen = (server, port) => new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve));
const stop = (server) =>
  new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });

// ---------- 道具 ----------

const results = [];
const test = async (name, fn) => {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  OK  ${name}`);
  } catch (e) {
    results.push({ name, ok: false });
    console.log(`  NG  ${name}\n      ${String(e.message || e).split('\n')[0]}`);
  }
};

const problems = [];
const outside = [];
let online = true;

/** ページを 開く。CSP の 違反・エラー・よそへの 通信を 集める */
async function openPage(context, url = BASE, { quiet = false } = {}) {
  const page = await context.newPage();
  page.setDefaultTimeout(TIMEOUT);
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if ((m.type() === 'error' || m.type() === 'warning') && online && !quiet) problems.push(`console.${m.type()}: ${m.text()} ${m.location().url ?? ''}`);
  });
  page.on('request', (r) => {
    const { protocol, origin } = new URL(r.url());
    if (protocol.startsWith('http') && origin !== ORIGIN && origin !== API) outside.push(r.url());
  });
  await page.goto(url);
  await page.waitForSelector('main');
  return page;
}

async function newPhone(options = {}) {
  const context = await browser.newContext({ viewport: { width: 393, height: 852 }, ...options });
  await context.addInitScript(() => {
    window.cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) => window.cspViolations.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  return context;
}

const violations = (page) => page.evaluate(() => window.cspViolations);
const go = async (page, id) => {
  await page.evaluate((h) => (location.hash = h), id);
  await page.waitForFunction((h) => location.hash === `#${h}`, id);
};

/** 登録の途中の入力を 端末に 入れて、最後の 2回の ボタンだけ 押して 登録する */
async function register(page) {
  await page.evaluate(() =>
    localStorage.setItem(
      'hoho.registrationDraft',
      JSON.stringify({ name: '新井 一郎', birthday: { year: 1950, month: 4, day: 1 }, letter: 'A', nickname: 'いちろう', gender: 'male', heightCm: 165, weightKg: 60, dailyGoalSteps: 5000, shareConsent: { agreed: true, decidedAt: new Date().toISOString() } }),
    ),
  );
  await page.reload();
  await go(page, 'register-permission');
  await page.getByRole('button', { name: 'つぎへ', exact: true }).click();
  await page.waitForFunction(() => location.hash === '#register-ready');
  await page.getByRole('button', { name: '冒険をはじめる' }).click();
  await page.getByLabel('今日の歩数').waitFor({ state: 'visible' });
}

/** スマホを持って steps 歩 歩いたときの 体の動きを 送る */
const walk = (page, steps) =>
  page.evaluate(async (steps) => {
    const startedAt = performance.now();
    for (;;) {
      const sec = (performance.now() - startedAt) / 1000;
      if (sec >= steps / 1.8) break;
      const y = 9.8 + 3 * Math.sin(2 * Math.PI * 1.8 * sec);
      window.dispatchEvent(new DeviceMotionEvent('devicemotion', { accelerationIncludingGravity: { x: 0, y, z: 0 }, interval: 16 }));
      await new Promise((r) => setTimeout(r, 1000 / 60));
    }
  }, steps);

/** ログイン中の人の、端末に 記録した 歩数の 合計 */
const storedSteps = (page) =>
  page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('hoho.v2') ?? 'null');
    const user = data?.users.find((u) => u.id === data.sessionUserId);
    return Object.values(user?.days ?? {}).reduce((sum, n) => sum + n, 0);
  });

/**
 * 立ち止まって 使えるようになるのを 待ち、冒険の成果が 出ていたら 見おわる。
 * URL に # が ないまま 開いたとき（アイコンから 開いた直後）は 成果の画面に 移らないので、出ていなくても よい
 */
const finishWalk = async (page) => {
  await page.waitForFunction(() => !document.querySelector('[inert]'));
  if ((await page.evaluate(() => location.hash)) === '#adventure-result') await page.getByRole('button', { name: 'つづける' }).click();
  await page.getByLabel('今日の歩数').waitFor({ state: 'visible' });
};

const homeSteps = async (page) => Number((await page.getByLabel('今日の歩数').innerText()).match(/今日\s*([\d,]+)\s*歩/)[1].replace(/,/g, ''));

const loadedFonts = (page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
    const faces = [...document.fonts];
    return {
      loaded: [...new Set(faces.filter((f) => f.status === 'loaded').map((f) => `${f.family.replace(/"/g, '')} ${f.weight}`))].sort(),
      failed: faces.filter((f) => f.status === 'error').length,
    };
  });

const brokenImages = (page) => page.evaluate(async () => {
  await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
  return [...document.images].filter((i) => !i.naturalWidth).map((i) => i.src);
});

const marked = (page) => page.evaluate(() => window.hohoMarker === true);
const mark = (page) => page.evaluate(() => (window.hohoMarker = true));
const versionOf = (page) => page.evaluate(() => document.querySelector('meta[name="hoho-version"]')?.getAttribute('content') ?? '1');
/** 新しい版が 届いて 待っている ところまで すすめる */
const fetchUpdate = async (page) => {
  await page.evaluate(async () => {
    const r = await navigator.serviceWorker.getRegistration();
    await r.update();
  });
  await page.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting);
};

// ---------- ここから テスト ----------

await listen(appServer, PORT);
await listen(apiServer, PORT + 1);
const browser = await chromium.launch({ channel: CHANNEL });

console.log('通信できない所でも 開ける');

await test('01 はじめて開いて 落とす量（Service Worker を 止めて 画面の分だけ 測る）', async () => {
  const context = await newPhone({ serviceWorkers: 'block' });
  sent.length = 0;
  // わざと 止めているので、登録できない という 知らせは 数えない
  const page = await openPage(context, BASE, { quiet: true });
  await loadedFonts(page);
  await page.waitForLoadState('networkidle');
  const report = (label) => {
    const sum = (re) => sent.filter((s) => re.test(s.path)).reduce((n, s) => n + s.bytes, 0);
    const fonts = sent.filter((s) => s.path.endsWith('.woff2'));
    console.log(`      ${label}：合計 ${kb(sum(/./))}（フォント ${fonts.length}個 ${kb(sum(/\.woff2$/))}・JS ${kb(sum(/\.js$/))}・CSS ${kb(sum(/\.css$/))}・絵 ${kb(sum(/\.(svg|png)$/))}）`);
  };
  report('はじめの画面まで');
  await register(page);
  await loadedFonts(page);
  await page.waitForLoadState('networkidle');
  report('登録して ホームを 出すまで');
  await context.close();
});

const context = await newPhone();
let page;

await test('02 はじめて開く：下のフォルダだけを 受けもつ Service Worker が 入り、よその通信と CSP の違反が ない', async () => {
  sent.length = 0;
  page = await openPage(context);
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  assert(scope === BASE, `受けもつ範囲が ${scope}`);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  assert(csp.includes(`connect-src 'self' ${API};`), `connect-src が ちがう：${csp}`);
  const manifest = await page.evaluate(async () => (await fetch(document.querySelector('link[rel=manifest]').href)).json());
  assert(manifest.start_url === './' && manifest.scope === './', 'manifest の start_url・scope');
  for (const icon of manifest.icons) {
    const ok = await page.evaluate(async (src) => (await fetch(new URL(src, document.querySelector('link[rel=manifest]').href))).ok, icon.src);
    assert(ok, `アイコンが ない：${icon.src}`);
  }
  const cached = await page.evaluate(async () => {
    let files = 0;
    let fonts = 0;
    let bytes = 0;
    let fontBytes = 0;
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        const size = (await (await cache.match(request)).arrayBuffer()).byteLength;
        files++;
        bytes += size;
        if (new URL(request.url).pathname.endsWith('.woff2')) {
          fonts++;
          fontBytes += size;
        }
      }
    }
    return { files, fonts, bytes, fontBytes };
  });
  console.log(`      先に 貯めた量：${cached.files}個 ${kb(cached.bytes)}（うち フォント ${cached.fonts}個 ${kb(cached.fontBytes)}）`);
  console.log(`      はじめて開いてから 貯め終わるまでに 配った量：${kb(sent.reduce((n, s) => n + s.bytes, 0))}`);
  assert(cached.bytes < 5 * 1024 * 1024, `貯める量が 多すぎる：${kb(cached.bytes)}`);
  assert((await violations(page)).length === 0, `CSP の違反：${await violations(page)}`);
  assert(outside.length === 0, `よその通信：${outside}`);
});

await test('03 CSP：決めた接続先の ほかには 送れない', async () => {
  const before = problems.length;
  const blocked = await page.evaluate(async (port) => {
    try {
      await fetch(`http://127.0.0.1:${port}/steal`, { method: 'POST', body: 'x' });
      return false;
    } catch {
      return true;
    }
  }, PORT + 7);
  assert(blocked, 'よその あて先に 送れてしまう');
  assert((await violations(page)).some((v) => v.startsWith('connect-src')), 'CSP で 止まっていない');
  await page.evaluate(() => (window.cspViolations.length = 0));
  problems.length = before; // わざと 起こした違反の エラー表示は 数えない
});

await test('04 登録して 歩く。サーバーへの 送受信は できて、返事は 貯まらない', async () => {
  await register(page);
  for (let i = 0; i < 50 && rpcCalls.length === 0; i++) await sleep(100);
  assert(rpcCalls.some((u) => u.includes('hoho_register_user')), `サーバーに 送っていない：${rpcCalls}`);
  await walk(page, 10);
  await finishWalk(page);
  assert((await storedSteps(page)) >= 8, `歩数が 記録されていない：${await storedSteps(page)}`);
  const urls = await page.evaluate(async () => {
    const all = [];
    for (const name of await caches.keys()) all.push(...(await (await caches.open(name)).keys()).map((r) => r.url));
    return all;
  });
  assert(urls.every((u) => u.startsWith(BASE)), `アプリの外の ものが 貯まっている：${urls.filter((u) => !u.startsWith(BASE))}`);
  assert((await violations(page)).length === 0, `CSP の違反：${await violations(page)}`);
});

await test('05 通信を切って 開きなおしても ホームが出て、文字と絵が 欠けず、歩数を 数えられる', async () => {
  const before = await storedSteps(page);
  online = false;
  await stop(appServer);
  await stop(apiServer);
  await context.setOffline(true);
  const response = await page.reload();
  assert(response.fromServiceWorker(), 'Service Worker から 出ていない');
  await page.getByLabel('今日の歩数').waitFor({ state: 'visible' });
  const fonts = await loadedFonts(page);
  assert(fonts.failed === 0, `読めなかった フォント：${fonts.failed}`);
  for (const face of ['BIZ UDPGothic 400', 'BIZ UDPGothic 700', 'DotGothic16 400']) assert(fonts.loaded.includes(face), `${face} が 出ていない：${fonts.loaded}`);
  assert((await brokenImages(page)).length === 0, `欠けた絵：${await brokenImages(page)}`);
  const shown = await homeSteps(page);
  await walk(page, 10);
  await finishWalk(page);
  assert((await storedSteps(page)) >= before + 8, `歩数が ふえない：${before} → ${await storedSteps(page)}`);
  assert((await homeSteps(page)) >= shown + 8, 'ホームの歩数が ふえない');
});

await test('06 通信を切ったまま 閉じて、ホーム画面の アイコンから 開きなおす。ほかの画面も 開ける', async () => {
  const steps = await storedSteps(page);
  await page.close();
  page = await openPage(context);
  await page.getByLabel('今日の歩数').waitFor({ state: 'visible' });
  assert((await storedSteps(page)) === steps, '歩数が 消えた');
  for (const route of ['records', 'records-month', 'me', 'me-text-size', 'me-share']) {
    await go(page, route);
    const fonts = await loadedFonts(page);
    assert(fonts.failed === 0, `${route}：読めなかった フォント ${fonts.failed}`);
    assert((await brokenImages(page)).length === 0, `${route}：欠けた絵 ${await brokenImages(page)}`);
  }
  assert((await violations(page)).length === 0, `CSP の違反：${await violations(page)}`);
});

console.log('新しい版への 切りかえ');

await test('07 歩いている間に 新しい版が 届いても 読みなおさない', async () => {
  await listen(appServer, PORT);
  await listen(apiServer, PORT + 1);
  await context.setOffline(false);
  online = true;
  await page.close();
  page = await openPage(context);
  await page.getByLabel('今日の歩数').waitFor({ state: 'visible' });
  const before = await storedSteps(page);
  await mark(page);
  // 読みなおされると 送っている途中で 失敗する。あとで 下の しるしで 確かめるので ここでは 受けとめる
  const walking = walk(page, 14).catch((e) => e);
  await page.waitForFunction(() => document.querySelector('[inert]') !== null);
  current = 2;
  await fetchUpdate(page);
  await sleep(1000);
  assert(await marked(page), '歩いている間に 読みなおした');
  await walking;
  await finishWalk(page);
  assert(await marked(page), '止まったあとに 読みなおした');
  assert((await storedSteps(page)) >= before + 10, `歩数が 消えた：${before} → ${await storedSteps(page)}`);
});

let typing;
await test('08 入力の途中の画面は 新しい版が 待っていても 読みなおさない', async () => {
  typing = await openPage(context, `${BASE}#me-profile-name`);
  await mark(typing);
  await typing.getByRole('textbox').fill('打ちかけの 名前');
  await sleep(1500);
  assert(await marked(typing), '読みなおした');
  assert((await typing.getByRole('textbox').inputValue()) === '打ちかけの 名前', '入力が 消えた');
  assert((await versionOf(typing)) === '1', '版が かわった');
});

await test('09 次に 開いたときに 新しい版になる。入力中の ほかのタブは そのまま', async () => {
  const launched = await openPage(context);
  await launched.waitForFunction(() => document.querySelector('meta[name="hoho-version"]')?.getAttribute('content') === '2');
  await launched.getByLabel('今日の歩数').waitFor({ state: 'visible' });
  assert((await storedSteps(launched)) > 0, '歩数が 消えた');
  assert(await marked(typing), '入力中のタブが 読みなおした');
  assert((await typing.getByRole('textbox').inputValue()) === '打ちかけの 名前', '入力が 消えた');
  await launched.close();
  await typing.close();
});

await test('10 長いあいだ 見ていなかった ホームに もどると 新しい版になる', async () => {
  await page.close();
  page = await openPage(context);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.getByLabel('今日の歩数').waitFor({ state: 'visible' });
  // さわって から 新しい版が 届く：このときは 切りかえない
  await page.mouse.click(5, 5);
  await mark(page);
  current = 3;
  await fetchUpdate(page);
  await sleep(1000);
  assert(await marked(page), 'さわったあとに 読みなおした');
  await page.evaluate(() => {
    const hide = (hidden) => {
      if (hidden) Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      else delete document.visibilityState;
      document.dispatchEvent(new Event('visibilitychange'));
    };
    hide(true);
    const realNow = Date.now;
    Date.now = () => realNow() + 31 * 60_000;
    hide(false);
  });
  await page.waitForFunction(() => document.querySelector('meta[name="hoho-version"]')?.getAttribute('content') === '3');
});

await test('11 全体：よその通信と エラーが ない', async () => {
  assert(outside.length === 0, `よその通信：${outside}`);
  assert(problems.length === 0, problems.slice(0, 3).join(' / '));
});

await browser.close();
if (appServer.listening) await stop(appServer);
if (apiServer.listening) await stop(apiServer);
rmSync(work, { recursive: true, force: true });

const ng = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - ng}/${results.length} 件 通った`);
process.exit(ng ? 1 : 0);

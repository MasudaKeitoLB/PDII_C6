// 配置の検査：全画面を 393×852（PC版は 1440×1024）で開き、
// 左右の余白が そろっていない箱・画面からはみ出す箱を一覧にして、スクリーンショットを残す。
// 使い方：開発サーバーを起動したまま `node e2e/layout-audit.mjs [出力フォルダ]`（ONLY=home,me で しぼる）
// STRICT=1 を つけると、画面や箱からの はみ出し・スクロールバーが 1つでも あれば 失敗で 終わる（CI 用）。
// 箱の中の 左右の差（asym-box）は、進み具合の棒や 検索の欄のように わざと そろえない所も 拾うので、一覧に 出すだけにする

import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const BASE = process.env.BASE || 'http://localhost:5173/';
const OUT = process.argv[2] || 'layout-audit';
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const STRICT = process.env.STRICT === '1';
mkdirSync(OUT, { recursive: true });

// ふだんの Windows の Chrome と同じく、スクロールバーが幅をとる状態で調べる（Playwright は 既定で かくす）
const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL || 'chrome', ignoreDefaultArgs: ['--hide-scrollbars'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 1200 } });
await page.goto(BASE);
await page.waitForSelector('aside');

const store = (body) =>
  page.evaluate(async (b) => {
    const s = await import('/src/lib/store.ts');
    return new Function('s', b)(s);
  }, body);
const go = async (id) => {
  await page.evaluate((h) => (location.hash = h), id);
  await page.waitForTimeout(350);
};

const NEW_USER = `s.resetAll(); s.registerAppUser({ name: '新井 一郎', birthday: { year: 1950, month: 4, day: 1 }, letter: 'A', nickname: 'いちろう', gender: 'male', heightCm: 165, weightKg: 60, dailyGoalSteps: 5000 }, true);`;
const SAMPLE = `s.resetAll(); s.loginAs('s-yamada');`;
const SIZE = (size) => `s.setTextSize(s.getStore().sessionUserId, '${size}');`;
const ADMIN = (id) => `s.setAdminSession('${id}');`;

/** 調べる場面：[名前, 準備, 画面, 開いてから 押す ボタン（画面の 中で 進む ところまで 調べるとき）] */
const CASES = [];
const userRoutes = ['home', 'records', 'records-month', 'me', 'me-goal', 'me-text-size', 'me-share', 'me-share-stop', 'me-profile', 'me-profile-name', 'me-profile-nickname', 'me-profile-height', 'me-profile-weight'];
for (const r of ['start', 'register-name', 'register-birthday', 'register-letter', 'register-nickname', 'register-gender', 'register-height', 'register-weight', 'register-goal', 'register-share', 'register-permission', 'register-ready', 'login-name', 'login-birthday', 'login-letter'])
  CASES.push([`guest-${r}`, `s.resetAll();`, r]);
for (const r of userRoutes) CASES.push([`sample-${r}`, SAMPLE, r]);
for (const r of userRoutes) CASES.push([`new-${r}`, NEW_USER, r]);
for (const size of ['large', 'xlarge']) for (const r of ['home', 'records', 'me', 'me-text-size']) CASES.push([`sample-${size}-${r}`, SAMPLE + SIZE(size), r]);
for (const size of ['large', 'xlarge']) CASES.push([`new-${size}-home`, NEW_USER + SIZE(size), 'home']);
CASES.push(['sample-walk-result', SAMPLE + `s.recordSteps('s-yamada', 2345);`, 'adventure-result']);
CASES.push(['sample-level-up', SAMPLE + `s.recordSteps('s-yamada', 2345);`, 'level-up']);
CASES.push(['new-walk-result', NEW_USER + `s.recordSteps(s.getStore().sessionUserId, 1600);`, 'adventure-result']);
// たから・ガチャ・着がえ・スタンプ（S-06〜S-09・S-15）
const ALL_ITEMS = `const at = new Date().toISOString(); s.updatePlay('s-yamada', (p) => ({ ...p, gains: ['hat-sakura', 'cloth-kon', 'tool-temari'].map((item) => ({ id: 'audit:' + item, at, item, from: 'gacha' })), look: { hat: 'hat-sakura', cloth: 'cloth-kon', tool: 'tool-temari', changedAt: at } }));`;
const playRoutes = ['treasure', 'treasure-gacha', 'treasure-dress', 'records-stamps'];
for (const r of playRoutes) CASES.push([`new-${r}`, NEW_USER, r]);
for (const size of ['normal', 'large', 'xlarge']) for (const r of playRoutes) CASES.push([`sample-${size}-${r}`, SAMPLE + ALL_ITEMS + SIZE(size), r]);
CASES.push(['sample-drops-result', SAMPLE + ALL_ITEMS + `s.recordSteps('s-yamada', 45000);`, 'adventure-result']);
// 使い方・季節の おだい・図鑑・称号（S-01・S-02・S-16・S-17）
for (const r of ['tutorial', 'together-quests', 'treasure-zukan', 'records-titles']) {
  CASES.push([`new-${r}`, NEW_USER, r]);
  for (const size of ['normal', 'large', 'xlarge']) CASES.push([`sample-${size}-${r}`, SAMPLE + SIZE(size), r]);
}
// ともだち・いっしょに歩く会・ありがとう（S-03・S-04・S-05）。見本の 相手と 会で 開く
const SOCIAL = (calls) => `return import('/src/lib/social.ts').then(async (m) => { for (const [name, args] of ${JSON.stringify(calls)}) await m.socialAct('s-yamada', name, args); });`;
const FRIENDS = SOCIAL([['number', { p_action: 'create' }]]);
const IN_CLUB = `return import('/src/lib/socialDemo.ts').then((d) => import('/src/lib/social.ts').then((m) => m.socialAct('s-yamada', 'club_join', { p_number: d.DEMO_CLUBS[0].number })));`;
for (const [name, prep, route, taps] of [
  ['together', '', 'together'],
  ['together-news', FRIENDS, 'together'],
  ['friends-first', '', 'together-friends'],
  ['friends', FRIENDS, 'together-friends'],
  ['friends-number', FRIENDS, 'together-friends', ['番号を 見せる']],
  ['friends-enter', FRIENDS, 'together-friends', ['番号を 入れる']],
  ['friends-answer', FRIENDS, 'together-friends', [/^とみこ/]],
  ['friends-person', FRIENDS, 'together-friends', [/^ふみえ/]],
  ['friends-block', FRIENDS, 'together-friends', [/^ふみえ/, 'もう 受け取らない']],
  ['friends-report', FRIENDS, 'together-friends', [/^ふみえ/, 'もう 受け取らない', '運営の人にも 知らせる']],
  ['friends-settings', FRIENDS, 'together-friends', ['設定']],
  ['thanks', FRIENDS, 'together-thanks'],
  ['thanks-to', FRIENDS, 'together-thanks', ['ありがとうを 送る']],
  ['thanks-word', FRIENDS, 'together-thanks', ['ありがとうを 送る', /^まさお/]],
  ['club-first', '', 'together-community'],
  ['club-search', '', 'together-community', ['会を さがす']],
  ['club-join', '', 'together-community', ['会を さがす', /^さくらの会/]],
  ['club-name', '', 'together-community', ['新しく 作る']],
  ['club', IN_CLUB, 'together-community'],
  ['club-members', IN_CLUB, 'together-community', [/^なかま/]],
  ['club-leave', IN_CLUB, 'together-community', ['会を ぬける']],
])
  for (const size of ['normal', 'large', 'xlarge']) CASES.push([`social-${size}-${name}`, SAMPLE + SIZE(size) + prep, route, taps]);
for (const r of ['admin-login', 'admin-pc-login']) CASES.push([`guest-${r}`, `s.resetAll(); s.setAdminSession(null);`, r]);
for (const r of ['admin-list', 'admin-user']) CASES.push([`cm-${r}`, SAMPLE + ADMIN('cm-sato-0412'), r]);
for (const r of ['admin-pc-list', 'admin-pc-user']) CASES.push([`staff-${r}`, SAMPLE + ADMIN('temari-tamura01'), r]);

// 広告・特典・お知らせ・歩く力の 記録・運営者の 登録（S-10〜S-14）
for (const r of ['treasure-coupons', 'me-notices', 'records-walktest']) {
  CASES.push([`sample-${r}`, SAMPLE, r], [`new-${r}`, NEW_USER, r]);
  for (const size of ['large', 'xlarge']) CASES.push([`sample-${size}-${r}`, SAMPLE + SIZE(size), r]);
}
CASES.push(['staff-walktest', SAMPLE + ADMIN('temari-tamura01'), 'admin-pc-walktest']);
CASES.push(['cm-walktest', SAMPLE + ADMIN('cm-sato-0412'), 'admin-pc-walktest']);
CASES.push(['operator-contents', SAMPLE + ADMIN('hoho-unei01'), 'admin-pc-contents']);

let broken = 0;
for (const [name, prep, route, taps = []] of CASES) {
  if (ONLY && !ONLY.some((o) => name.includes(o))) continue;
  await go('start');
  await store(prep);
  if (route === 'admin-user' || route === 'admin-pc-user') {
    // 測定結果は 一覧から開く
    await go(route.replace('-user', '-list'));
    const card = route.includes('pc') ? page.getByRole('link', { name: '山田 花子', exact: true }) : page.getByRole('button', { name: /^山田 花子 79歳/ });
    await card.click();
    await page.waitForTimeout(350);
  } else {
    await go(route);
  }
  const frame = page.locator('[data-frame]').first();
  for (const tap of taps) {
    await frame.getByRole('button', typeof tap === 'string' ? { name: tap, exact: true } : { name: tap }).first().click();
    await page.waitForTimeout(350);
  }
  await frame.screenshot({ path: `${OUT}/${name}.png` });
  const found = await page.evaluate(() => {
    const frame = document.querySelector('[data-frame]');
    const f = frame.getBoundingClientRect();
    const out = [];
    const label = (e) => {
      const raw = typeof e.className === 'string' ? e.className : e.getAttribute('class') || '';
      const cls = raw.replace(/_([a-zA-Z0-9]+)_[a-z0-9]+_\d+/g, '$1').split(' ').filter(Boolean).join('.');
      const t = (e.getAttribute('aria-label') || e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 24);
      return `${e.tagName.toLowerCase()}.${cls} "${t}"`;
    };
    const isBoxed = (e, cs) =>
      (cs.borderLeftStyle !== 'none' && cs.borderLeftWidth !== '0px') ||
      (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent') ||
      cs.boxShadow !== 'none' ||
      ['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA'].includes(e.tagName);
    for (const e of frame.querySelectorAll('*')) {
      const bar = e.offsetWidth - e.clientWidth - (parseFloat(getComputedStyle(e).borderLeftWidth) || 0) - (parseFloat(getComputedStyle(e).borderRightWidth) || 0);
      if (bar > 0.5 && e.scrollHeight > e.clientHeight) out.push({ kind: 'scrollbar', el: label(e), width: +bar.toFixed(1) });
      const r = e.getBoundingClientRect();
      if (r.width < 8 || r.height < 8) continue;
      const cs = getComputedStyle(e);
      if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue;
      if (e.closest('[aria-hidden="true"]')) continue;
      if (!isBoxed(e, cs)) continue;
      // 画面からはみ出す
      const left = r.left - f.left;
      const right = f.right - r.right;
      if ((left < -0.5 || right < -0.5) && !(left <= 0.5 && right <= 0.5)) {
        out.push({ kind: 'overflow', el: label(e), left: +left.toFixed(1), right: +right.toFixed(1) });
      }
      // 画面に対する 左右の余白の差（はば広の箱だけ）。進みぐあいの棒の 中身は、はばが 値そのもの なので 数えない
      const isFill = e.parentElement.style.getPropertyValue('--ratio') !== '';
      if (!isFill && left > 0.5 && right > 0.5 && left < 80 && right < 80 && Math.abs(left - right) > 1.5 && r.width > f.width * 0.5) {
        out.push({ kind: 'asym-screen', el: label(e), left: +left.toFixed(1), right: +right.toFixed(1) });
      }
      // 親の箱に対する 左右の余白の差
      let parent = e.parentElement;
      while (parent && parent !== frame && !isBoxed(parent, getComputedStyle(parent))) parent = parent.parentElement;
      if (!parent || parent === frame) continue;
      const p = parent.getBoundingClientRect();
      const pl = r.left - p.left;
      const pr = p.right - r.right;
      if (pl < -0.5 || pr < -0.5) {
        out.push({ kind: 'out-of-box', el: label(e), in: label(parent), left: +pl.toFixed(1), right: +pr.toFixed(1) });
      } else if (pl < 60 && pr < 60 && Math.abs(pl - pr) > 1.5 && r.width > p.width * 0.5) {
        out.push({ kind: 'asym-box', el: label(e), in: label(parent), left: +pl.toFixed(1), right: +pr.toFixed(1) });
      }
    }
    return out;
  });
  console.log(`## ${name} (${route})${found.length ? '' : '  -- ok'}`);
  for (const x of found) console.log('   ', JSON.stringify(x));
  broken += found.filter((x) => x.kind !== 'asym-box').length;
}
await browser.close();
console.log(`\n配置の崩れ：${broken} 件`);
if (STRICT && broken > 0) process.exit(1);

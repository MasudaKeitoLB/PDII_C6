// 全ボタンの動作テスト：画面を実際に押して、押したとおりに動くかを確かめる。
// 使い方：動作テスト用の開発サーバー（npm run dev:e2e。接続の値が入らない）を起動したまま `npm run e2e`。別のアドレスは BASE=http://…/ で指定。
// ブラウザは入っている Chrome を使う（E2E_CHANNEL=msedge で Edge）。

import { chromium } from 'playwright-core';

const BASE = process.env.BASE || 'http://localhost:5173/';
const CHANNEL = process.env.E2E_CHANNEL || 'chrome';
const TIMEOUT = 8000;

const browser = await chromium.launch({ channel: CHANNEL });
const page = await browser.newPage({ viewport: { width: 1500, height: 1100 } });

/** 外の Google Fonts を読まない（そのときの ネットワークで 開くのが 遅れて テストが落ちないように。文字は ほかのフォントで出る） */
const blockFonts = (target) =>
  target.route(/fonts\.(googleapis|gstatic)\.com/, (route) =>
    route.fulfill({ status: 200, contentType: route.request().url().includes('googleapis') ? 'text/css' : 'font/woff2', body: '' }),
  );
await blockFonts(page);
page.setDefaultTimeout(TIMEOUT);

const results = [];
const problems = [];
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') problems.push(`console.${m.type()}: ${m.text()} ${m.location().url ?? ''}`);
});

// ---- 道具 ----
const hash = () => page.evaluate(() => location.hash.replace(/^#/, ''));
const go = async (id) => {
  await page.evaluate((h) => (location.hash = h), id);
  await page.waitForFunction((h) => location.hash === `#${h}`, id);
};
const btn = (name) => page.getByRole('button', { name, exact: true });
const btnLike = (name) => page.getByRole('button', { name });
const dialog = (name) => page.getByRole('dialog', { name });
const reset = async () => {
  await btn('データを はじめの状態に もどす').click();
  await waitHash('start');
};
const waitHash = (id) => page.waitForFunction((h) => location.hash === `#${h}`, id);
const enterSample = async () => {
  await page.getByRole('button', { name: /^サンプルの利用者/ }).click();
  await waitHash('home');
};
const enterAdmin = async (account, pc) => {
  await page.locator('aside li', { hasText: account }).getByRole('button', { name: pc ? 'PC版で入る' : 'スマホ版で入る' }).click();
  await waitHash(pc ? 'admin-pc-list' : 'admin-list');
};
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const visible = async (locator, msg) => {
  await locator.first().waitFor({ state: 'visible' }).catch(() => {
    throw new Error(`見つからない：${msg}`);
  });
};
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
const checked = async (name) => {
  await page.getByRole('radio', { name }).and(page.locator('[aria-checked=true]')).waitFor({ state: 'visible' }).catch(() => {
    throw new Error(`${name} が選ばれていない`);
  });
};

await page.goto(BASE);
await page.waitForSelector('aside');

// ---- 利用者アプリ ----
console.log('利用者アプリ');

await test('01 はじめの画面：「はじめて使う」で登録へ、「前に使ったことがある」でログインへ', async () => {
  await reset();
  await btn('はじめて使う').click();
  await waitHash('register-name');
  await go('start');
  await btn('前に使ったことがある').click();
  await waitHash('login-name');
});

await test('02 サンプルの利用者で入ると、山田 花子さんのホームが開く', async () => {
  await reset();
  await enterSample();
  await visible(page.locator('aside').getByText('山田 花子さん（レベル12・今日 3,210歩）'), 'いまの状態の表示');
});

await test('03 下のタブ：記録・わたし・冒険を行き来できる', async () => {
  await btn('記録').click();
  await waitHash('records');
  await btn('わたし').click();
  await waitHash('me');
  await btn('冒険').click();
  await waitHash('home');
});

await test('04 記録：「1か月」と「1週間」を切りかえると選びが移る', async () => {
  await btn('記録').click();
  await waitHash('records');
  await page.getByRole('radio', { name: '1か月' }).click();
  await waitHash('records-month');
  await checked('1か月');
  await page.getByRole('radio', { name: '1週間' }).click();
  await waitHash('records');
  await checked('1週間');
});

await test('05 記録：「戻る」で記録の画面を出る', async () => {
  await btn('戻る').click();
  await page.waitForFunction(() => !/^#records/.test(location.hash));
});

await test('06 わたし：4つの行がそれぞれの画面へ進む', async () => {
  await go('me');
  await btnLike(/^1日の目標歩数/).click();
  await waitHash('me-goal');
  await go('me');
  await btnLike(/文字の大きさ/).click();
  await waitHash('me-text-size');
  await go('me');
  await btnLike(/^記録を見せる相手/).click();
  await waitHash('me-share');
  await go('me');
  await btn('お名前・身長・体重').click();
  await waitHash('me-profile');
});

await test('07 目標歩数：＋500歩で 5,500歩になり、「この目標にする」で わたしの行に出る', async () => {
  await reset();
  await enterSample();
  await go('me-goal');
  await btn('＋ 500歩').click();
  await btn('この目標にする').click();
  await waitHash('me');
  await visible(btnLike(/^1日の目標歩数.*5,500歩/), '1日の目標歩数 5,500歩の行');
});

await test('08 目標歩数：－500歩で 下がる', async () => {
  await go('me-goal');
  await btn('－ 500歩').click();
  await btn('－ 500歩').click();
  await btn('この目標にする').click();
  await waitHash('me');
  await visible(btnLike(/^1日の目標歩数.*4,500歩/), '1日の目標歩数 4,500歩の行');
});

await test('09 文字の大きさ：「とても大きい」を選んで決めると わたしの行に出て、ホームも崩れない', async () => {
  await go('me-text-size');
  await page.getByRole('radio', { name: /^とても大きい/ }).click();
  assert((await page.getByRole('radio', { name: /^とても大きい/ }).getAttribute('aria-checked')) === 'true', '選びが移っていない');
  await btn('この大きさにする').click();
  await waitHash('me');
  await visible(btnLike(/文字の大きさ.*とても大きい/), '文字の大きさ とても大きい の行');
  await btn('冒険').click();
  await waitHash('home');
  await visible(page.getByLabel('今日の歩数'), 'ホームの今日の歩数');
});

await test('10 文字の大きさ：「ふつう」にもどせる', async () => {
  await go('me-text-size');
  await page.getByRole('radio', { name: /^ふつう/ }).click();
  await btn('この大きさにする').click();
  await waitHash('me');
  await visible(btnLike(/文字の大きさ.*ふつう/), '文字の大きさ ふつう の行');
});

await test('11 記録を見せる相手：「やめずにもどる」で何も変わらない', async () => {
  await go('me-share');
  await page.getByRole('button', { name: '見せるのを やめる', exact: true }).first().click();
  await visible(dialog('見せるのをやめる確認'), '確認の窓');
  await btn('やめずに もどる').click();
  await dialog('見せるのをやめる確認').waitFor({ state: 'detached' });
  await go('me');
  await visible(btnLike(/^記録を見せる相手.*2か所/), '見せている相手 2か所');
});

await test('12 記録を見せる相手：確認で「見せるのをやめる」を押すと 1か所へる', async () => {
  await go('me-share');
  await page.getByRole('button', { name: '見せるのを やめる', exact: true }).first().click();
  await visible(dialog('見せるのをやめる確認'), '確認の窓');
  await dialog('見せるのをやめる確認').getByRole('button', { name: '見せるのを やめる', exact: true }).click();
  await dialog('見せるのをやめる確認').waitFor({ state: 'detached' });
  await go('me');
  await visible(btnLike(/^記録を見せる相手.*1か所/), '見せている相手 1か所');
});

await test('13 お名前・呼び名の変更：新しい名前が行に出る', async () => {
  await go('me-profile-name');
  const input = page.getByRole('textbox');
  await input.fill('山田 はなよ');
  await btn('このお名前にする').click();
  await waitHash('me-profile');
  await visible(btnLike(/^お名前 山田 はなよ/), '新しいお名前の行');
  await go('me-profile-nickname');
  await page.getByRole('textbox').fill('はなちゃん');
  await btn('この呼び名にする').click();
  await waitHash('me-profile');
  await visible(btnLike(/^呼び名 はなちゃん/), '新しい呼び名の行');
});

await test('14 身長・体重の変更：1cm ふやす／1kg へらすが 行に出る', async () => {
  await go('me-profile-height');
  await btn('1cm ふやす').click();
  await btn('この身長にする').click();
  await waitHash('me-profile');
  await visible(btnLike(/^身長 153cm/), '身長 153cm の行');
  await go('me-profile-weight');
  await btn('1kg へらす').click();
  await btn('この体重にする').click();
  await waitHash('me-profile');
  await visible(btnLike(/^体重 49kg/), '体重 49kg の行');
});

await test('15 ログアウト：「やめずにもどる」で残り、「ログアウトする」ではじめの画面へ', async () => {
  await go('me-profile');
  await btnLike(/ログアウトする$/).first().click();
  await visible(dialog('ログアウトの確認'), 'ログアウトの確認の窓');
  await btn('やめずに もどる').click();
  await dialog('ログアウトの確認').waitFor({ state: 'detached' });
  assert((await hash()) === 'me-profile', 'やめたのに画面が変わった');
  await btnLike(/ログアウトする$/).first().click();
  await dialog('ログアウトの確認').getByRole('button', { name: 'ログアウトする', exact: true }).click();
  await waitHash('start');
  await visible(page.locator('aside').getByText('利用者アプリ：ログインしていません'), 'ログアウト後の状態');
});

await test('16 歩く：歩きスマホ防止が出て、立ち止まると外れる', async () => {
  await reset();
  await enterSample();
  await page.getByRole('button', { name: /^歩きはじめる/ }).click();
  await visible(dialog('歩きスマホ防止'), '歩きスマホ防止の画面');
  await btn('立ち止まる').click();
  await dialog('歩きスマホ防止').waitFor({ state: 'detached', timeout: 10000 });
  await page.getByRole('button', { name: /^歩きはじめる/ }).waitFor({ state: 'visible' });
});

await test('17 2,345歩 歩いて止まったことにする：冒険の成果 → レベルアップ（12→13）→ ホーム', async () => {
  await reset();
  await enterSample();
  await page.getByRole('button', { name: /^2,345歩 歩いて 止まったことにする/ }).click();
  await waitHash('adventure-result');
  await btn('つづける').click();
  await waitHash('level-up');
  await visible(page.getByLabel('レベル12から13に上がりました'), 'レベル12→13の表示');
  await btn('つづける').click();
  await waitHash('home');
  await visible(page.locator('aside').getByText(/レベル13/), 'レベル13の状態');
});

// ---- 管理者画面（スマホ版）----
console.log('管理者画面（スマホ）');

await test('18 ログイン：空欄・まちがい・パスワード表示・成功', async () => {
  await reset();
  await go('admin-login');
  await page.getByRole('button', { name: 'ログイン', exact: true }).click();
  await visible(page.getByText('アカウントIDと パスワードを 入れてください'), '空欄の注意');
  await page.locator('#admin-phone-id').fill('cm-sato-0412');
  await page.locator('#admin-phone-password').fill('wrong-password');
  await page.getByRole('button', { name: 'ログイン', exact: true }).click();
  await visible(page.getByText('アカウントIDか パスワードが ちがいます'), 'まちがいの注意');
  await btn('パスワードを 表示する').click();
  assert((await page.locator('#admin-phone-password').getAttribute('type')) === 'text', 'パスワードが表示されない');
  await page.locator('#admin-phone-password').fill('hoho-2026');
  await page.getByRole('button', { name: 'ログイン', exact: true }).click();
  await waitHash('admin-list');
});

await test('19 一覧：並べかえ（名前順↔歩数が少ない順）と「更新」', async () => {
  const names = () => page.getByRole('button', { name: /歳・/ }).evaluateAll((els) => els.map((e) => e.innerText.split('\n')[0]));
  const bySteps = await names();
  await page.getByRole('radio', { name: '名前順' }).click();
  const byName = await names();
  assert(JSON.stringify(bySteps) !== JSON.stringify(byName), '並びが変わらない');
  assert(byName.length === 6, `担当の6人が出ていない（${byName.length}人）`);
  await page.getByRole('radio', { name: '歩数が少ない順' }).click();
  assert(JSON.stringify(await names()) === JSON.stringify(bySteps), '元の並びにもどらない');
  await btn('更新').click();
  assert((await names()).length === 6, '更新のあと一覧がこわれた');
});

await test('20 測定結果：一覧から開いて、期間を切りかえ、「一覧」でもどる', async () => {
  await page.getByRole('button', { name: /^山田 花子 79歳/ }).click();
  await waitHash('admin-user');
  await visible(page.getByRole('heading', { name: '山田 花子 さん' }), '利用者の見出し');
  await page.getByRole('radio', { name: '1か月' }).click();
  await checked('1か月');
  await page.getByRole('radio', { name: '1週間' }).click();
  await checked('1週間');
  await btn('一覧').click();
  await waitHash('admin-list');
});

await test('21 目標歩数の変更（管理者から）：利用者アプリの目標にも反映される', async () => {
  await page.getByRole('button', { name: /^山田 花子 79歳/ }).click();
  await waitHash('admin-user');
  await btn('変更する').click();
  await visible(dialog('1日の目標歩数を変える'), '目標変更の窓');
  await btn('変えずに もどる').click();
  await dialog('1日の目標歩数を変える').waitFor({ state: 'detached' });
  await btn('変更する').click();
  await btn('＋ 500歩').click();
  await btn('この目標にする').click();
  await dialog('1日の目標歩数を変える').waitFor({ state: 'detached' });
  await enterSample();
  await go('me');
  await visible(btnLike(/^1日の目標歩数.*5,500歩/), '管理者が変えた目標 5,500歩');
});

await test('22 管理者のログアウトでログイン画面にもどる', async () => {
  await enterAdmin('佐藤 恵子', false);
  await btn('ログアウト').click();
  await waitHash('admin-login');
});

// ---- 管理者画面（PC版）----
console.log('管理者画面（PC）');

await test('23 PCログイン：まちがいは入れず、正しい組み合わせで一覧へ', async () => {
  await go('admin-pc-login');
  await page.locator('#admin-pc-id').fill('temari-tamura01');
  await page.locator('#admin-pc-password').fill('nope');
  await page.getByRole('button', { name: 'ログイン', exact: true }).click();
  await visible(page.getByText('アカウントIDか パスワードが ちがいます'), 'まちがいの注意');
  await page.locator('#admin-pc-password').fill('hoho-2026');
  await page.getByRole('button', { name: 'ログイン', exact: true }).click();
  await waitHash('admin-pc-list');
});

await test('24 PC一覧：名前でさがす・「記録が届いていない」だけ・並び順・最新にする', async () => {
  const rows = () => page.locator('a[href*="admin-pc-user"], a[href^="#admin-pc-user"]').count();
  const link = (name) => page.getByRole('link', { name, exact: true });
  await visible(link('山田 花子'), '山田 花子の行');
  await page.getByRole('searchbox').fill('山田');
  await visible(link('山田 花子'), '検索後の山田 花子');
  assert((await link('鈴木 和子').count()) === 0, '検索で絞られていない');
  await page.getByRole('searchbox').fill('');
  await page.getByRole('radio', { name: /^記録が届いていない/ }).click();
  assert((await link('山田 花子').count()) === 0, '届いていない人だけになっていない');
  await visible(link('田中 幸子'), '届いていない人（田中 幸子）');
  await page.getByRole('radio', { name: /^すべて/ }).click();
  await visible(link('山田 花子'), 'すべてにもどす');
  const first = () => page.locator('select').evaluate((s) => s.value);
  const before = await first();
  const opts = await page.locator('select option').evaluateAll((os) => os.map((o) => o.value));
  assert(opts.length >= 2, '並び順の選びが足りない');
  await page.locator('select').selectOption(opts.find((v) => v !== before));
  assert((await first()) !== before, '並び順が変わらない');
  await btn('最新にする').click();
  await visible(link('山田 花子'), '最新にしたあとの一覧');
  void rows;
});

await test('25 PC測定結果：開いて、期間・目標の窓・一覧へもどる', async () => {
  await page.getByRole('link', { name: '山田 花子', exact: true }).click();
  await waitHash('admin-pc-user');
  await visible(page.getByRole('heading', { name: '山田 花子 さん' }), '利用者の見出し');
  await page.getByRole('radio', { name: '1か月' }).click();
  await checked('1か月');
  await page.getByRole('radio', { name: '1週間' }).click();
  await checked('1週間');
  await btn('変更する').click();
  await visible(dialog('1日の目標歩数を変える'), '目標変更の窓');
  await btn('変えずに もどる').click();
  await dialog('1日の目標歩数を変える').waitFor({ state: 'detached' });
  await page.getByRole('link', { name: '利用者の一覧', exact: true }).first().click();
  await waitHash('admin-pc-list');
});

await test('26 見せるのをやめた人は、管理者の一覧から消える（N-14）', async () => {
  await reset();
  await enterSample();
  await go('me-share');
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: '見せるのを やめる', exact: true }).first().click();
    await dialog('見せるのをやめる確認').getByRole('button', { name: '見せるのを やめる', exact: true }).click();
    await dialog('見せるのをやめる確認').waitFor({ state: 'detached' });
  }
  await enterAdmin('田村 美咲', true);
  assert((await page.getByRole('link', { name: '山田 花子', exact: true }).count()) === 0, '施設の一覧に残っている');
  await enterAdmin('佐藤 恵子', false);
  assert((await page.getByRole('button', { name: /^山田 花子 79歳/ }).count()) === 0, '担当の一覧に残っている');
});

// ---- 体の動きで 歩数を数える（M-03・M-11）----
console.log('体の動きで 歩数を数える');

/**
 * スマホを持って steps 歩 歩いたときの 体の動きを、実際の時間に合わせて 1秒に rate 回 送る
 * （iPhone・Chrome は 60、Firefox は 10 ほど）。target で 送るページを えらべる
 */
const walkMotion = (steps, { hz = 1.8, amp = 3, rate = 60 } = {}, target = page) =>
  target.evaluate(
    async ({ steps, hz, amp, rate }) => {
      // 送る回数ではなく 実際の時間で止める（PC が重くて 待ちが長くなっても、送る波が ちょうど steps 歩分になるように）
      const startedAt = performance.now();
      for (;;) {
        const sec = (performance.now() - startedAt) / 1000;
        if (sec >= steps / hz) break;
        const y = 9.8 + amp * Math.sin(2 * Math.PI * hz * sec);
        window.dispatchEvent(new DeviceMotionEvent('devicemotion', { accelerationIncludingGravity: { x: 0, y, z: 0 }, interval: 1000 / rate }));
        await new Promise((r) => setTimeout(r, 1000 / rate));
      }
    },
    { steps, hz, amp, rate },
  );
/** 手で 2回 ゆらしただけの 動き */
const shakeMotion = () =>
  page.evaluate(async () => {
    const startedAt = performance.now();
    for (let i = 0; i < 90; i++) {
      const sec = (performance.now() - startedAt) / 1000;
      const bump = (at) => 6 * Math.exp(-(((sec - at) / 0.08) ** 2));
      window.dispatchEvent(new DeviceMotionEvent('devicemotion', { accelerationIncludingGravity: { x: 0, y: 9.8 + bump(0.4) + bump(0.9), z: 0 }, interval: 16 }));
      await new Promise((r) => setTimeout(r, 1000 / 60));
    }
  });
const setPageHidden = (hidden) =>
  page.evaluate((h) => {
    if (h) Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    else delete document.visibilityState;
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
const todayStatus = () => page.locator('aside').getByText(/山田 花子さん（レベル\d+・今日 [\d,]+歩）/).innerText();
const todaySteps = async () => Number((await todayStatus()).match(/今日 ([\d,]+)歩/)[1].replace(/,/g, ''));

await test('28 体の動きで歩くと 歩きスマホ防止が出て、止まると外れて 冒険の成果へ。歩数も ふえる', async () => {
  await reset();
  await enterSample();
  const before = await todaySteps();
  await walkMotion(10);
  await visible(dialog('歩きスマホ防止'), '歩きスマホ防止の画面');
  await dialog('歩きスマホ防止').waitFor({ state: 'detached', timeout: 10000 });
  await waitHash('adventure-result');
  const added = (await todaySteps()) - before;
  assert(Math.abs(added - 10) <= 2, `ふえた歩数が ${added}歩`);
});

await test('29 手で 2回 ゆらしただけでは ロックも出ず、歩数も ふえない', async () => {
  await reset();
  await enterSample();
  const before = await todaySteps();
  await shakeMotion();
  await page.waitForTimeout(500);
  assert((await dialog('歩きスマホ防止').count()) === 0, 'ロックが出た');
  assert((await todaySteps()) === before, '歩数が ふえた');
});

await test('30 ログインしていない間に歩いた分は、だれにも入らない', async () => {
  await reset();
  const before = await page.evaluate(async () => {
    const s = await import('/src/lib/store.ts');
    return s.findUser('s-yamada').days;
  });
  await walkMotion(10);
  await page.waitForTimeout(2500);
  await enterSample();
  const after = await page.evaluate(async () => {
    const s = await import('/src/lib/store.ts');
    return s.findUser('s-yamada').days;
  });
  assert(JSON.stringify(after) === JSON.stringify(before), 'ログインしていない間の歩数が 入った');
});

await test('31 歩いている途中で 画面が隠れると、すぐに ロックが外れる', async () => {
  await reset();
  await enterSample();
  await walkMotion(8);
  await visible(dialog('歩きスマホ防止'), '歩きスマホ防止の画面');
  await setPageHidden(true);
  await dialog('歩きスマホ防止').waitFor({ state: 'detached', timeout: 1000 });
  await setPageHidden(false);
  await waitHash('adventure-result');
});

await test('32 歩数の精度を確かめる画面（チーム用）：10歩で B が 10±1、記録すると 一覧に出る', async () => {
  await reset();
  await go('check-steps');
  await btn('はじめる').click();
  await walkMotion(10);
  await page.waitForTimeout(600);
  const b = Number(await page.locator('[data-variant="B"]').innerText());
  assert(Math.abs(b - 10) <= 1, `B が ${b}歩`);
  await page.getByLabel('実際の歩数').fill('10');
  await btn('記録する').click();
  await visible(page.getByRole('cell', { name: '手に持つ' }), '記録の行');
  await btn('記録を消す').click();
  await btn('おわる').click();
});

await test('33 iPhone：まだ許可していないと ホームに案内が出て、ボタンを押すと 許可を求めて 数えはじめる', async () => {
  const ios = await browser.newPage({ viewport: { width: 1500, height: 1100 } });
  await blockFonts(ios);
  ios.setDefaultTimeout(TIMEOUT);
  ios.on('pageerror', (e) => problems.push(`pageerror(iPhone): ${e.message}`));
  // iPhone の Safari と同じく、ボタン操作の中で呼んだときだけ 許可を求められる（それ以外は NotAllowedError）
  await ios.addInitScript(() => {
    window.__motionAsked = 0;
    DeviceMotionEvent.requestPermission = () => {
      if (!navigator.userActivation?.isActive) return Promise.reject(new DOMException('ボタン操作が必要', 'NotAllowedError'));
      window.__motionAsked += 1;
      return Promise.resolve('granted');
    };
  });
  try {
    await ios.goto(BASE);
    await ios.waitForSelector('aside');
    await ios.evaluate(async () => {
      const s = await import('/src/lib/store.ts');
      s.resetAll();
      s.loginAs('s-yamada');
      location.hash = 'home';
    });
    const allow = ios.getByRole('button', { name: '歩数を 数えはじめる', exact: true });
    await allow.click();
    await allow.waitFor({ state: 'detached' });
    assert((await ios.evaluate(() => window.__motionAsked)) === 1, 'ボタン操作の中で 許可を求めていない');
    await ios.locator('aside').getByText('体の動き：数えられます').first().waitFor({ state: 'visible' });
  } finally {
    await ios.close();
  }
});

// ---- Android版 ----
console.log('Android版');

const ANDROID_CHROME_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Mobile Safari/537.36';
const FIREFOX_ANDROID_UA = 'Mozilla/5.0 (Android 14; Mobile; rv:144.0) Gecko/144.0 Firefox/144.0';

/**
 * スマホ（412×915、指で触れる）として 開いた ページ。init で ブラウザの ちがいを まねる。
 * 確認パネルは出ないので、サンプルの利用者には 試作のサーバー（store.ts）から入る
 */
const openPhone = async ({ userAgent = ANDROID_CHROME_UA, init } = {}) => {
  const phone = await browser.newPage({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, userAgent });
  await blockFonts(phone);
  phone.setDefaultTimeout(TIMEOUT);
  phone.on('pageerror', (e) => problems.push(`pageerror(スマホ): ${e.message}`));
  phone.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') problems.push(`console.${m.type()}(スマホ): ${m.text()} ${m.location().url ?? ''}`);
  });
  if (init) await phone.addInitScript(init);
  await phone.goto(BASE);
  await phone.evaluate(async () => {
    const s = await import('/src/lib/store.ts');
    s.resetAll();
    s.loginAs('s-yamada');
    location.hash = 'home';
  });
  await phone.getByLabel('今日の歩数').waitFor({ state: 'visible' });
  return phone;
};
/** 山田 花子さんの これまでの歩数の合計（試作のサーバーから読む） */
const totalSteps = (target) =>
  target.evaluate(async () => {
    const s = await import('/src/lib/store.ts');
    return Object.values(s.findUser('s-yamada').days).reduce((a, b) => a + b, 0);
  });
const cannotCountNotice = (target) => target.getByRole('region', { name: '歩数を数える準備' }).getByText('いまは 歩数を 数えられません');

/** Android の古い Chrome・Samsung Internet：requestPermission が無い（Permissions API はある） */
const NO_PERMISSION_BUTTON = () => {
  delete DeviceMotionEvent.requestPermission;
  Object.defineProperty(navigator, 'userAgentData', { configurable: true, get: () => ({ platform: 'Android', mobile: true }) });
};

await test('34 Android の Chrome：許可のボタンなしで 数えられ、案内も出ない', async () => {
  const phone = await openPhone({ init: NO_PERMISSION_BUTTON });
  try {
    const before = await totalSteps(phone);
    await walkMotion(10, {}, phone);
    assert((await phone.getByRole('region', { name: '歩数を数える準備' }).count()) === 0, '数えられるのに 案内が出た');
    await phone.waitForTimeout(2300);
    const added = (await totalSteps(phone)) - before;
    assert(Math.abs(added - 10) <= 2, `ふえた歩数が ${added}歩`);
  } finally {
    await phone.close();
  }
});

await test('35 Android：モーション センサーを止めていると 案内が出て 数えない。設定を直すと 消える', async () => {
  // (a) requestPermission が無く、Permissions API が「ブロック」を返す（Samsung Internet・古い Chrome）
  const phone = await openPhone({
    init: () => {
      delete DeviceMotionEvent.requestPermission;
      const status = new EventTarget();
      status.state = 'denied';
      window.__accelerometer = status;
      const query = navigator.permissions.query.bind(navigator.permissions);
      navigator.permissions.query = (desc) => (desc?.name === 'accelerometer' ? Promise.resolve(status) : query(desc));
    },
  });
  try {
    await visible(cannotCountNotice(phone), '数えられない案内');
    const before = await totalSteps(phone);
    await walkMotion(8, {}, phone);
    await phone.waitForTimeout(500);
    assert((await totalSteps(phone)) === before, '止めているのに 数えた');
    await phone.evaluate(() => {
      window.__accelerometer.state = 'granted';
      window.__accelerometer.dispatchEvent(new Event('change'));
    });
    await cannotCountNotice(phone).waitFor({ state: 'detached' });
  } finally {
    await phone.close();
  }
  // (b) Chrome 152 から：requestPermission が「denied」を返す
  const chrome = await openPhone({ init: () => (DeviceMotionEvent.requestPermission = () => Promise.resolve('denied')) });
  try {
    await visible(cannotCountNotice(chrome), '数えられない案内（Chrome 152 から）');
  } finally {
    await chrome.close();
  }
});

await test('36 値が届かないと 3秒で 案内が出て、「もう一度 たしかめる」で 値が届けば 消える', async () => {
  const phone = await openPhone({ init: NO_PERMISSION_BUTTON });
  try {
    // センサーを止めた Chrome と同じく、中身のない値が 1回だけ届く
    await phone.evaluate(() => window.dispatchEvent(new DeviceMotionEvent('devicemotion')));
    await visible(cannotCountNotice(phone), '値が届かない案内');
    await phone.getByRole('button', { name: 'もう一度 たしかめる', exact: true }).click();
    await walkMotion(3, {}, phone);
    await cannotCountNotice(phone).waitFor({ state: 'detached' });
  } finally {
    await phone.close();
  }
});

await test('37 PC の画面では 値が届かなくても ホームに案内を出さず、確認パネルに出す', async () => {
  await reset();
  await enterSample();
  await page.evaluate(() => window.dispatchEvent(new DeviceMotionEvent('devicemotion')));
  await page.locator('aside').getByText('値が届いていません。PC では ふつう', { exact: false }).waitFor({ state: 'visible', timeout: 6000 });
  assert((await page.getByRole('region', { name: '歩数を数える準備' }).count()) === 0, 'PC のホームに 案内が出た');
});

await test('38 Firefox（1秒に 10回）：数えられ、確かめる画面の B も 10±1', async () => {
  const phone = await openPhone({
    userAgent: FIREFOX_ANDROID_UA,
    init: () => {
      delete DeviceMotionEvent.requestPermission;
      Object.defineProperty(navigator, 'userAgentData', { configurable: true, get: () => undefined });
      const query = navigator.permissions.query.bind(navigator.permissions);
      // Firefox は accelerometer を 知らない
      navigator.permissions.query = (desc) => (desc?.name === 'accelerometer' ? Promise.reject(new TypeError('accelerometer is not a valid value')) : query(desc));
    },
  });
  try {
    const before = await totalSteps(phone);
    await walkMotion(10, { rate: 10 }, phone);
    await phone.waitForTimeout(2300);
    const added = (await totalSteps(phone)) - before;
    assert(Math.abs(added - 10) <= 2, `ふえた歩数が ${added}歩`);
    await phone.evaluate(() => (location.hash = 'check-steps'));
    await phone.getByRole('button', { name: 'はじめる', exact: true }).click();
    await walkMotion(10, { rate: 10 }, phone);
    await phone.waitForTimeout(600);
    const b = Number(await phone.locator('[data-variant="B"]').innerText());
    assert(Math.abs(b - 10) <= 1, `B が ${b}歩`);
    await visible(phone.getByText('Android・Firefox'), '端末の表示');
  } finally {
    await phone.close();
  }
});

// ---- ゲームの核（エリア・ボス・絵の無い敵）----
console.log('ゲームの核');

/** 大きな歩数は ページの中で store の関数を呼んで入れる（山田さんは はじめ 28,550歩の所に いる） */
const walkInStore = (steps) =>
  page.evaluate(async (n) => {
    const s = await import('/src/lib/store.ts');
    s.recordSteps('s-yamada', n);
    s.finishAdventure('s-yamada');
  }, steps);
const YAMADA_START = 28550;

await test('39 ボスの手前まで進めて 歩くと、成果に「ボス」と「あと」が出る', async () => {
  await reset();
  await enterSample();
  await walkInStore(119000 - YAMADA_START);
  await page.getByRole('button', { name: /^2,345歩 歩いて 止まったことにする/ }).click();
  await waitHash('adventure-result');
  await visible(page.getByText(/ボス はなふぶき\s+あと 8,655歩/), '成果の ボスの行');
  // この歩数では レベルは上がらない（レベル29のまま）ので、成果から そのまま ホームへ
  await btn('つづける').click();
  await waitHash('home');
  await visible(page.getByLabel('ボス はなふぶき あと 8,655歩'), 'ホームの ボスの残り歩数');
  await visible(page.locator('[data-enemy="hanafubuki"]'), 'ホームの ボスの絵');
});

await test('40 エリア1をこえると、こえたことの行が出て、ホームの敵が エリア2の敵になる', async () => {
  await reset();
  await enterSample();
  await visible(page.getByLabel('いまいる所：はなあかりの小道'), 'はじめのエリアの名前');
  await page.evaluate(async (n) => {
    const s = await import('/src/lib/store.ts');
    s.recordSteps('s-yamada', n);
  }, 130000 - YAMADA_START);
  await go('adventure-result');
  await visible(page.getByText('はなあかりの小道を こえた。次は わかばの田んぼ道'), 'こえたことの行');
  await btn('つづける').click();
  await waitHash('level-up');
  await btn('つづける').click();
  await waitHash('home');
  await visible(page.getByLabel('いまいる所：わかばの田んぼ道'), '次のエリアの名前');
  const enemy = await page.locator('[data-frame] [data-enemy]').first().getAttribute('data-enemy');
  const area = await page.evaluate(async (id) => {
    const d = await import('/src/data/enemies.ts');
    return d.ENEMIES.find((e) => e.id === id)?.area;
  }, enemy);
  assert(area === 2, `ホームの敵が ${enemy}（エリア${area}）`);
});

// エリア5（みのりの里山）の敵は まだ絵が無い。絵ができたら、まだ絵の無い エリアに うつす
await test('41 絵の無い敵（エリア5以降）が出ても、代わりの絵が出て、コンソールのエラーが 0件', async () => {
  const before = problems.length;
  await reset();
  await enterSample();
  // 580,000歩：エリア5の道の中（エリア4の 450,000歩と 同じ 道のり）。750歩の区切りに ちょうど合うので、このあと 2,345歩で 3体に会う
  await walkInStore(580000 - YAMADA_START);
  await go('records');
  await go('home');
  await visible(page.getByLabel('いまいる所：みのりの里山'), 'エリア5の名前');
  await visible(page.locator('[data-frame] svg[data-placeholder]'), 'ホームの 代わりの絵');
  await page.getByRole('button', { name: /^2,345歩 歩いて 止まったことにする/ }).click();
  await waitHash('adventure-result');
  await visible(page.getByRole('list', { name: /^たおした敵/ }).locator('svg[data-placeholder]'), '成果の 代わりの絵');
  const count = await page.getByRole('list', { name: /^たおした敵/ }).locator('svg[data-placeholder]').count();
  assert(count === 3, `代わりの絵が ${count}こ`);
  await page.waitForTimeout(300);
  assert(problems.length === before, problems.slice(before, before + 3).join(' / '));
});

// ---- 演出と音・設定 ----
console.log('演出と音・設定');

/** 「わたし」の 入・切の 行（aria-pressed で 入・切を 読む） */
const prefRow = (name) => page.getByRole('button', { name: new RegExp(`^${name}`) });
const pressedOf = async (name) => (await prefRow(name).getAttribute('aria-pressed')) === 'true';
/** 入・切を want に そろえる */
const setPref = async (name, want) => {
  if ((await pressedOf(name)) !== want) await prefRow(name).click();
  await prefRow(name).and(page.locator(`[aria-pressed="${want}"]`)).waitFor({ state: 'visible' }).catch(() => {
    throw new Error(`${name} が ${want ? '入' : '切'}に ならない`);
  });
};
/** 歩いた分を 入れて、成果の画面を 開く（ボタンを 押さずに 開くので、ボタンの 音は 入らない） */
const openResultWithSteps = async (steps) => {
  await page.evaluate(async (n) => {
    const s = await import('/src/lib/store.ts');
    s.recordSteps('s-yamada', n);
  }, steps);
  await go('adventure-result');
  await visible(page.getByRole('list', { name: /^たおした敵/ }), '成果の 敵の絵');
};

await test('42 わたし：音・歩いている間の音・動きをへらす の入・切を 押して かえられ、開きなおしても のこる', async () => {
  await reset();
  await enterSample();
  await go('me');
  for (const name of ['音', '歩いている間の音', '動きをへらす']) await visible(prefRow(name), `${name} の行`);
  assert((await pressedOf('音')) === true, '音は はじめ 入');
  assert((await pressedOf('歩いている間の音')) === false, '歩いている間の音は はじめ 切');
  assert((await pressedOf('動きをへらす')) === false, '動きをへらすは はじめ 切');
  await visible(prefRow('歩いている間の音').getByText('切', { exact: true }), '切の 表示');
  await setPref('音', false);
  await setPref('歩いている間の音', true);
  await setPref('動きをへらす', true);
  await visible(prefRow('音').getByText('切', { exact: true }), '音の 切の 表示');
  await page.reload();
  await page.waitForSelector('aside');
  await waitHash('me');
  await visible(prefRow('音'), '開きなおした あとの 音の行');
  assert((await pressedOf('音')) === false, '音の 切が のこっていない');
  assert((await pressedOf('歩いている間の音')) === true, '歩いている間の音の 入が のこっていない');
  assert((await pressedOf('動きをへらす')) === true, '動きをへらすの 入が のこっていない');
  // もとに もどす
  await setPref('音', true);
  await setPref('歩いている間の音', false);
  await setPref('動きをへらす', false);
});

await test('43 音が「切」のときは 鳴らさず、「入」のときは 成果の画面で 鳴らそうとする（にせの AudioContext で 数える）', async () => {
  await page.addInitScript(() => {
    const audio = { contexts: 0, notes: 0 };
    window.__audio = audio;
    const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime() {} });
    const node = () => ({ connect() {} });
    class FakeAudioContext {
      constructor() {
        audio.contexts += 1;
        this.state = 'running';
        this.currentTime = 0;
        this.destination = node();
      }
      resume() {
        return Promise.resolve();
      }
      createGain() {
        return { ...node(), gain: param() };
      }
      createOscillator() {
        audio.notes += 1;
        return { ...node(), type: 'sine', frequency: param(), start() {}, stop() {} };
      }
    }
    window.AudioContext = FakeAudioContext;
    window.webkitAudioContext = FakeAudioContext;
  });
  await page.reload();
  await page.waitForSelector('aside');
  await reset();
  await enterSample();
  await go('me');
  await setPref('音', false);
  await page.evaluate(() => (window.__audio.notes = 0));
  await openResultWithSteps(2345);
  await page.waitForTimeout(800);
  const off = await page.evaluate(() => window.__audio.notes);
  assert(off === 0, `切なのに ${off}回 鳴らそうとした`);
  await btn('つづける').click();
  await waitHash('level-up');
  await btn('つづける').click();
  await waitHash('home');
  assert((await page.evaluate(() => window.__audio.notes)) === 0, '切なのに レベルアップや ボタンで 鳴らそうとした');

  await go('me');
  await setPref('音', true);
  await page.evaluate(() => (window.__audio.notes = 0));
  await openResultWithSteps(2345);
  await page.waitForFunction(() => window.__audio.notes > 0, null, { timeout: 3000 }).catch(() => {
    throw new Error('入なのに 成果の画面で 鳴らそうとしない');
  });
  assert((await page.evaluate(() => window.__audio.contexts)) === 1, 'AudioContext は 1つだけ 作る');
});

await test('44 動きをへらすが「入」のとき、成果の画面の アニメーションが 止まっている', async () => {
  await reset();
  await enterSample();
  const animOf = () =>
    page.evaluate(() => {
      const li = document.querySelector('[aria-label^="たおした敵"] li');
      const st = getComputedStyle(li);
      return { name: st.animationName, duration: parseFloat(st.animationDuration) || 0 };
    });
  // 切のときは 動いている（テストが 意味を もつことの 確かめ）
  await openResultWithSteps(2345);
  const moving = await animOf();
  assert(moving.name !== 'none' && moving.duration > 0.1, `切なのに 動いていない（${moving.name} ${moving.duration}s）`);
  await btn('つづける').click();
  await waitHash('level-up');
  await btn('つづける').click();
  await waitHash('home');

  await reset();
  await enterSample();
  await go('me');
  await setPref('動きをへらす', true);
  await openResultWithSteps(2345);
  const still = await animOf();
  assert(still.name === 'none' || still.duration <= 0.001, `入なのに 動いている（${still.name} ${still.duration}s）`);
  await btn('つづける').click();
  await waitHash('level-up');
  await visible(page.getByLabel(/に上がりました$/), 'レベルの 数字');
  const sparkle = await page.evaluate(() => {
    const st = getComputedStyle(document.querySelector('[aria-label$="に上がりました"] span:last-child'));
    return { name: st.animationName, duration: parseFloat(st.animationDuration) || 0 };
  });
  assert(sparkle.name === 'none' || sparkle.duration <= 0.001, `レベルアップの 数字が 動いている（${sparkle.name}）`);
  await btn('つづける').click();
  await waitHash('home');
  await go('me');
  await setPref('動きをへらす', false);
});

// ---- アニメーション（段階B〜E）----
console.log('アニメーション');

/** 動いている 要素の animation（名前・長さ・再生の 状態） */
const animsOf = (selector) =>
  page.evaluate(
    (sel) =>
      [...document.querySelectorAll(sel)].map((e) => {
        const st = getComputedStyle(e);
        return { kind: e.dataset.walkAnim ?? e.dataset.enemyMotion ?? '', name: st.animationName, duration: parseFloat(st.animationDuration) || 0, play: st.animationPlayState };
      }),
    selector,
  );
const stillAnim = (a) => a.name === 'none' || a.duration <= 0.001;
/** 道の帯の いまの 横の位置（px） */
const roadX = () => page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('[data-walk-anim="road"]')).transform).m41);
const walkSceneIs = (state, timeout = TIMEOUT) =>
  page.waitForFunction((st) => document.querySelector('[data-walk-scene]')?.dataset.walkScene === st, state, { timeout }).catch(() => {
    throw new Error(`歩行中の 場面が ${state} に ならない`);
  });
/** 成果の画面の 戦闘：おわったか と HP の 数 */
const battleState = () =>
  page.evaluate(() => {
    const b = document.querySelector('[data-battle]');
    return { state: b?.dataset.battle, hp: [...(b?.querySelectorAll('[data-hp-left]') ?? [])].map((e) => Number(e.dataset.hpLeft)) };
  });
const battleDone = (timeout) =>
  page.waitForFunction(() => document.querySelector('[data-battle]')?.dataset.battle === 'done', null, { timeout }).catch(() => {
    throw new Error(`戦闘が ${timeout}ms で おわらない`);
  });
/** 手に入れた ポイントの 目に見える 数と、読み上げる 数 */
const shownPoints = () =>
  page.evaluate(() => {
    const hidden = [...document.querySelectorAll('.visually-hidden')].find((e) => e.nextElementSibling?.getAttribute('aria-hidden') === 'true');
    return { shown: hidden?.nextElementSibling?.textContent, read: hidden?.textContent };
  });
/** 成果 →（レベルアップ）→ ホーム */
const finishResult = async () => {
  await btn('つづける').click();
  await page.waitForFunction(() => /^#(level-up|home)$/.test(location.hash));
  if ((await hash()) === 'level-up') {
    await btn('つづける').click();
    await waitHash('home');
  }
};

await test('45 歩行中の画面：道と主人公が 流れ、立ち止まると ゆっくり 止まる（文字は そのまま）', async () => {
  await reset();
  await enterSample();
  await page.getByRole('button', { name: /^歩きはじめる/ }).click();
  await visible(dialog('歩きスマホ防止'), '歩きスマホ防止の画面');
  await walkSceneIs('moving');
  const moving = await animsOf('[data-walk-anim]');
  assert(moving.some((a) => a.kind === 'road') && moving.some((a) => a.kind === 'hero'), '道と 主人公の 動きが ない');
  assert(moving.every((a) => !stillAnim(a) && a.play === 'running'), `流れていない（${JSON.stringify(moving.find((a) => stillAnim(a) || a.play !== 'running'))}）`);
  const x1 = await roadX();
  await page.waitForTimeout(300);
  const x2 = await roadX();
  assert(Math.abs(x2 - x1) > 1, `道の 位置が かわらない（${x1} → ${x2}）`);
  await visible(dialog('歩きスマホ防止').getByText('歩いています', { exact: true }), '「歩いています」の 文字');
  await visible(dialog('歩きスマホ防止').getByText('止まると、自動で使えるようになります'), '下の 文');
  await btn('立ち止まる').click();
  // ロックが 外れる（2.5秒）より 前に、ゆっくり 止まりおわる
  await walkSceneIs('stopped', 2400);
  const stopped = await animsOf('[data-walk-anim]');
  assert(stopped.every((a) => a.play === 'paused'), '止まっても 流れている');
  const y1 = await roadX();
  await page.waitForTimeout(300);
  const y2 = await roadX();
  assert(Math.abs(y2 - y1) < 0.01, `止まっても 道が うごく（${y1} → ${y2}）`);
  await dialog('歩きスマホ防止').waitFor({ state: 'detached', timeout: 10000 });
});

await test('46 成果の画面：戦闘で HPバーが 出て 750 → 0 に へり、おわると +30。画面を さわると すぐ おわる', async () => {
  await reset();
  await enterSample();
  await openResultWithSteps(2345);
  await visible(page.locator('[data-battle] [data-hp-left]'), '戦闘の HPバー');
  const first = await battleState();
  assert(first.state === 'playing', 'はじめから おわっている');
  assert(first.hp.length === 3 && first.hp.every((v) => v === 750), `はじめの HP が ${first.hp}`);
  // 文字と 絵は はじめから ある
  await visible(page.getByRole('list', { name: /^たおした敵/ }), 'たおした敵の 列');
  await battleDone(8000);
  const last = await battleState();
  assert(last.hp.every((v) => v === 0), `おわりの HP が ${last.hp}`);
  const pts = await shownPoints();
  assert(pts.shown === '+30' && pts.read === '+30', `ポイントが ${JSON.stringify(pts)}`);
  // もう一度 開いて、すぐ 画面を さわると すぐ おわりの 形
  await reset();
  await enterSample();
  await openResultWithSteps(2345);
  assert((await battleState()).state === 'playing', '2回目が はじめから おわっている');
  await page.getByRole('heading', { name: 'おかえりなさい！' }).click();
  await battleDone(600);
  const skipped = await battleState();
  assert(skipped.hp.every((v) => v === 0), `さわった あとの HP が ${skipped.hp}`);
  assert((await shownPoints()).shown === '+30', 'さわった あとの ポイントが +30 でない');
  await finishResult();
});

await test('47 ホーム：次の敵の HPバーと「あと ○歩」が 歩いた歩数と 合う（ボスは ボスの残り）', async () => {
  await reset();
  await enterSample();
  const hpOf = () =>
    page.evaluate(() => {
      const box = document.querySelector('[data-next-hp]');
      const el = box?.querySelector('[data-hp-left]');
      const fill = el?.querySelector('span > span');
      return {
        kind: box?.dataset.nextHp,
        left: Number(el?.dataset.hpLeft),
        total: Number(el?.dataset.hpTotal),
        text: el?.textContent ?? '',
        ratio: fill ? fill.offsetWidth / fill.parentElement.clientWidth : NaN,
      };
    });
  let walked = 0;
  for (const add of [0, 300, 450, 749]) {
    if (add > 0) {
      await walkInStore(add);
      walked += add;
      await go('records');
      await go('home');
    }
    // 道中は 750歩ごとに 出会う。次の出会いまで = 750 − （いまの位置 ÷ 750 の あまり）
    const expected = 750 - ((YAMADA_START + walked) % 750);
    const hp = await hpOf();
    assert(hp.kind === 'enemy' && hp.left === expected && hp.total === 750, `${walked}歩で ${JSON.stringify(hp)}（${expected}歩の はず）`);
    assert(hp.text.includes(`あと ${expected}歩`), `${walked}歩で 文字が「${hp.text}」`);
    assert(Math.abs(hp.ratio - expected / 750) < 0.03, `${walked}歩で バーの 長さが ${hp.ratio.toFixed(2)}`);
    await visible(page.getByLabel(`次の敵に 会うまで あと ${expected}歩`), '次の敵までの 読み上げ');
  }
  // ボス：のこりの歩数（左上の 行と 同じ数）
  await walkInStore(121000 - YAMADA_START - walked);
  await go('records');
  await go('home');
  const boss = await hpOf();
  assert(boss.kind === 'boss' && boss.left === 9000 && boss.total === 10000, `ボスの HP が ${JSON.stringify(boss)}`);
  assert(boss.text.includes('あと 9,000歩'), `ボスの 文字が「${boss.text}」`);
  assert(Math.abs(boss.ratio - 0.9) < 0.03, `ボスの バーの 長さが ${boss.ratio.toFixed(2)}`);
  await visible(page.getByLabel('ボス はなふぶき あと 9,000歩'), '左上の ボスの 行');
  // 文字の大きさ（ふつう・大きい・とても大きい）で、次の敵の バーが 主人公・ポイントの枠・エリア名・ボスの行に 重ならず、場面から はみ出さない
  const setSize = (size) =>
    page.evaluate(async (sz) => {
      const s = await import('/src/lib/store.ts');
      s.setTextSize('s-yamada', sz);
    }, size);
  const hpOverlap = () =>
    page.evaluate(() => {
      const r = document.querySelector('[data-next-hp] [data-hp-left]').getBoundingClientRect();
      const f = document.querySelector('[data-frame]').getBoundingClientRect();
      const hit = (sel) => {
        const o = document.querySelector(sel)?.getBoundingClientRect();
        return Boolean(o) && r.left < o.right && o.left < r.right && r.top < o.bottom && o.top < r.bottom;
      };
      return {
        hero: hit('[data-frame] img[data-hero]'),
        point: hit('[class*="pointWindow"]'),
        place: hit('[aria-label^="いまいる所"]'),
        bossRow: hit('[aria-label^="ボス "]'),
        outside: r.left < f.left || r.right > f.right,
      };
    });
  const noOverlapEachSize = async (label, text) => {
    for (const size of ['normal', 'large', 'xlarge']) {
      await setSize(size);
      await go('records');
      await go('home');
      const hp = await hpOf();
      assert(hp.text.includes(text), `${label}・${size}：文字が「${hp.text}」`);
      const o = await hpOverlap();
      assert(Object.values(o).every((v) => !v), `${label}・${size}：重なっている ${JSON.stringify(o)}`);
    }
  };
  try {
    await noOverlapEachSize('ボス（あと 9,000歩）', 'あと 9,000歩');
    // ボスの はじめ（いちばん 長い 数「あと 10,000歩」）
    await reset();
    await enterSample();
    await walkInStore(120000 - YAMADA_START);
    await noOverlapEachSize('ボスの はじめ', 'あと 10,000歩');
    // ふつうの敵（頭の上・とても大きいときは 足もとの下）
    await reset();
    await enterSample();
    await noOverlapEachSize('ふつうの敵', 'あと 700歩');
  } finally {
    await setSize('normal');
  }
});

/** 動きが 止まっているかを まとめて 確かめる（ホームの敵・歩行中の道・戦闘・画面に 重ねる 演出） */
const expectStill = async (label) => {
  await reset();
  await enterSample();
  await go('home');
  const enemy = await animsOf('[data-enemy-motion], [data-enemy-motion] *');
  assert(enemy.length >= 1 && enemy.every(stillAnim), `${label}：ホームの敵が 動いている（${JSON.stringify(enemy.find((a) => !stillAnim(a)))}）`);
  // 歩行中：はじめから 止まった 絵
  await page.getByRole('button', { name: /^歩きはじめる/ }).click();
  await visible(dialog('歩きスマホ防止'), '歩きスマホ防止の画面');
  await walkSceneIs('still');
  const walkAnims = await animsOf('[data-walk-anim]');
  assert(walkAnims.length > 0 && walkAnims.every(stillAnim), `${label}：歩行中の 道が 動いている（${JSON.stringify(walkAnims.find((a) => !stillAnim(a)))}）`);
  await btn('立ち止まる').click();
  await dialog('歩きスマホ防止').waitFor({ state: 'detached', timeout: 10000 });
  // 戦闘：開いた ときから 結果（たおした・ポイント）だけ
  await openResultWithSteps(2345);
  const st = await battleState();
  assert(st.state === 'done', `${label}：戦闘が はじめから おわっていない`);
  assert(st.hp.length >= 3 && st.hp.every((v) => v === 0), `${label}：戦闘の HP が ${st.hp}`);
  const pts = await shownPoints();
  assert(pts.shown === pts.read, `${label}：ポイントが すぐ 出ない（${JSON.stringify(pts)}）`);
  const battleAnims = await animsOf('[data-battle] *');
  assert(battleAnims.every(stillAnim), `${label}：戦闘の 中で 動いている（${JSON.stringify(battleAnims.find((a) => !stillAnim(a)))}）`);
  // [data-battle] の 外の 画面に 重ねる 演出（レアの 光）も 止まって 見えない
  const overlay = await page.evaluate(() => {
    const root = document.querySelector('[data-battle-overlay]');
    if (!root) return null;
    return {
      skip: root.hasAttribute('data-skip'),
      parts: [...root.querySelectorAll('*')].map((e) => {
        const cs = getComputedStyle(e);
        return { opacity: Number(cs.opacity), anim: cs.animationName === 'none' || (parseFloat(cs.animationDuration) || 0) <= 0.001, trans: (parseFloat(cs.transitionDuration) || 0) <= 0.001 };
      }),
    };
  });
  assert(overlay && overlay.skip && overlay.parts.length > 0, `${label}：画面に 重ねる 演出が ない（${JSON.stringify(overlay)}）`);
  assert(overlay.parts.every((x) => x.opacity === 0 && x.anim && x.trans), `${label}：画面に 重ねる 演出が 動いている（${JSON.stringify(overlay.parts)}）`);
  await finishResult();
};

await test('48 動きをへらす（わたしの 設定・端末の 視差効果を減らす）のとき、ホームの敵・歩行中の道・戦闘の 動きが 止まっている', async () => {
  // 「わたし」の 動きをへらす
  await reset();
  await enterSample();
  await go('me');
  await setPref('動きをへらす', true);
  try {
    await expectStill('わたしの 設定');
  } finally {
    await go('me');
    await setPref('動きをへらす', false);
  }
  // 端末の「視差効果を減らす」（prefers-reduced-motion）
  await page.emulateMedia({ reducedMotion: 'reduce' });
  try {
    await expectStill('端末の 設定');
  } finally {
    await page.emulateMedia({ reducedMotion: null });
  }
});

/** にせの AudioContext（43 と 同じ）。鳴らそうとした 音の 数を window.__audio.notes に 数える */
const fakeAudio = () => {
  const audio = { contexts: 0, notes: 0 };
  window.__audio = audio;
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime() {} });
  const node = () => ({ connect() {} });
  class FakeAudioContext {
    constructor() {
      audio.contexts += 1;
      this.state = 'running';
      this.currentTime = 0;
      this.destination = node();
    }
    resume() {
      return Promise.resolve();
    }
    createGain() {
      return { ...node(), gain: param() };
    }
    createOscillator() {
      audio.notes += 1;
      return { ...node(), type: 'sine', frequency: param(), start() {}, stop() {} };
    }
  }
  window.AudioContext = FakeAudioContext;
  window.webkitAudioContext = FakeAudioContext;
};

await test('49 成果の画面を 開いたまま 歩きはじめても、ロックの下で 音を 鳴らしなおさず、戦闘は おわりの 形', async () => {
  if (!(await page.evaluate(() => Boolean(window.__audio)))) {
    await page.addInitScript(fakeAudio);
    await page.reload();
    await page.waitForSelector('aside');
  }
  await reset();
  await enterSample();
  await go('me');
  await setPref('音', true);
  // ボタンの 音を 数えないよう、成果の画面を 開く 前に 0 に もどす
  await page.evaluate(() => (window.__audio.notes = 0));
  await openResultWithSteps(2345);
  // 1体目を たおした 音（約1.4秒）が 鳴るのを 待つ（ここまで 画面には さわらない）
  await page.waitForFunction(() => window.__audio.notes > 0, null, { timeout: 4000 }).catch(() => {
    throw new Error('成果の画面で 音を 鳴らそうとしない');
  });
  await page.waitForTimeout(300);
  const before = await page.evaluate(() => window.__audio.notes);
  // 画面に さわらず 体の動きで 歩く（2秒ごとに 歩数が 記録されて 成果が かわる）
  await walkMotion(8);
  await visible(dialog('歩きスマホ防止'), '歩きスマホ防止の画面');
  assert((await battleState()).state === 'done', '歩いている間も 戦闘が 動いている');
  await dialog('歩きスマホ防止').waitFor({ state: 'detached', timeout: 10000 });
  await page.waitForTimeout(2000);
  const after = await page.evaluate(() => window.__audio.notes);
  assert(after === before, `歩いている間・止まった あとに ${after - before}回 鳴らそうとした`);
  await finishResult();
});

// ---- ステージ（エリアごとの 場面と ギミック）----
console.log('ステージ');

/** その エリアの 道の はじめ（＋1,000歩）まで 進めて、ホームを 開く（エリア1は 山田さんの はじめの 位置のまま） */
const openStageHome = async (area) => {
  await reset();
  await enterSample();
  const target = (area - 1) * 130000 + 1000;
  if (target > YAMADA_START) await walkInStore(target - YAMADA_START);
  await go('records');
  await go('home');
  await page.locator(`[data-stage="area${area}"][data-layout="home"]`).waitFor({ state: 'attached' }).catch(() => {
    throw new Error(`エリア${area}の 場面が 出ない`);
  });
};
/** ホームの 場面の ようす（data 属性・背景の 絵・ギミック・7色の 糸） */
const stageInfo = () =>
  page.evaluate(() => {
    const st = document.querySelector('[data-stage][data-layout="home"]');
    const bg = st?.querySelector('img[data-stage-bg]');
    return {
      stage: st?.dataset.stage,
      time: st?.dataset.time,
      weather: st?.dataset.weather,
      motion: st?.dataset.motion,
      paused: st?.hasAttribute('data-paused'),
      // 読み上げられる もの（aria-hidden の 外）。押せる 目じるしの ボタンだけの はず
      exposed: st
        ? [...st.querySelectorAll('*')]
            .filter((e) => !e.closest('[aria-hidden="true"]'))
            .map((e) => (e.matches('button[data-stage-tap][aria-label]') ? 'tap' : `${e.tagName.toLowerCase()}.${e.getAttribute('class') ?? ''}`))
        : null,
      // 描いている 粒（動く 物）の 数
      parts: st?.querySelectorAll('[data-part]').length ?? 0,
      bg: bg ? { art: bg.dataset.stageBg, loaded: bg.complete && bg.naturalWidth > 0 } : null,
      gimmicks: [...(st?.querySelectorAll('[data-gimmick]') ?? [])].map((e) => e.dataset.gimmick),
      threads: [...document.querySelectorAll('[aria-label^="いまいる所"] [data-thread-state]')].map((e) => e.dataset.threadState),
    };
  });
/**
 * 目じるしの ボタンが 主人公・敵・HPバー・ポイントの枠・エリア名・ボスの行に 重ならず、場面から はみ出さず、小さすぎない。
 * くらべる 相手が 見つからないときは「重ならない」と せず、missing に 入れる（ボスの行は needBoss の ときだけ）
 */
const tapOverlap = (needBoss) =>
  page.evaluate((needBoss) => {
    const r = document.querySelector('[data-stage-tap]').getBoundingClientRect();
    const f = document.querySelector('[data-frame]').getBoundingClientRect();
    const sc = document.querySelector('[data-stage][data-layout="home"]').getBoundingClientRect().width / 393;
    const missing = [];
    const hit = (name, sel, required = true) => {
      const el = document.querySelector(sel);
      if (!el) {
        if (required) missing.push(name);
        return false;
      }
      const o = el.getBoundingClientRect();
      return r.left < o.right && o.left < r.right && r.top < o.bottom && o.top < r.bottom;
    };
    const hits = {
      hero: hit('hero', '[data-frame] img[data-hero]'),
      enemy: hit('enemy', '[data-frame] [data-enemy-motion]'),
      hp: hit('hp', '[data-next-hp] [data-hp-left]'),
      point: hit('point', '[class*="pointWindow"]'),
      place: hit('place', '[aria-label^="いまいる所"]'),
      bossRow: hit('bossRow', '[aria-label^="ボス "]', needBoss),
    };
    // 押せる 大きさ：場面の 座標で はば 54px・高さ 44px 以上
    return { missing, hits, outside: r.left < f.left || r.right > f.right, small: r.width < 54 * sc - 0.5 || r.height < 44 * sc - 0.5 };
  }, needBoss);
const expectTapClear = async (where, needBoss = false) => {
  const o = await tapOverlap(needBoss);
  assert(o.missing.length === 0, `${where}：くらべる 相手が 出ていない（${o.missing}）`);
  const bad = Object.entries(o.hits)
    .filter(([, v]) => v)
    .map(([k]) => k);
  assert(bad.length === 0 && !o.outside && !o.small, `${where}：目じるしが 重なる・はみ出す・小さい ${JSON.stringify(o)}`);
};
const STAGE_CASES = [
  { area: 1, tap: '桜の木', weathers: ['sunny', 'cloudy'] },
  { area: 3, tap: '風鈴', weathers: ['sunny'] },
  // 柿の木は 主人公の 左（エリア名の 札の 下）
  { area: 5, tap: '柿の木', weathers: ['sunny', 'cloudy'] },
  { area: 6, tap: '縁側の家', weathers: ['snow', 'sunny'] },
];

await test('50 エリア1・3・5・6 の ホーム：エリアの 場面（data-stage）・ギミック・目じるしの ボタン・7色の 糸が 出ている', async () => {
  for (const c of STAGE_CASES) {
    await openStageHome(c.area);
    const info = await stageInfo();
    const where = `エリア${c.area}`;
    assert(info.stage === `area${c.area}`, `${where}：data-stage が ${info.stage}`);
    assert(['morning', 'day', 'evening', 'night'].includes(info.time), `${where}：時間帯が ${info.time}`);
    assert(c.weathers.includes(info.weather), `${where}：天気が ${info.weather}`);
    assert(info.motion === 'moving' && !info.paused, `${where}：動いていない（${info.motion} ${info.paused}）`);
    assert(
      info.exposed?.length === 1 && info.exposed[0] === 'tap',
      `${where}：押せる 目じるしの ほかに 読み上げられる ものが ある（${JSON.stringify(info.exposed)}）`,
    );
    assert(info.parts >= 1 && info.parts <= 12, `${where}：描いている 粒が ${info.parts}こ`);
    assert(info.bg && info.bg.loaded, `${where}：背景の 絵が 出ていない（${JSON.stringify(info.bg)}）`);
    assert(info.gimmicks.length >= 1, `${where}：ギミックが ない`);
    await visible(btn(c.tap), `${where}の 目じるし「${c.tap}」`);
    // 7色の 糸：いまの 道が 1つ、もどった 道が エリアの 番号 − 1
    assert(info.threads.length === 7, `${where}：糸が ${info.threads.length}つ`);
    assert(info.threads[c.area - 1] === 'current', `${where}：いまの 道の 糸が ${info.threads[c.area - 1]}`);
    assert(info.threads.filter((t) => t === 'restored').length === c.area - 1, `${where}：もどった 糸が ${info.threads}`);
    await expectTapClear(where);
  }
  // 文字の 大きさを かえても 目じるしは 重ならない（エリア1・ボスの 手前）
  const setSize = (size) =>
    page.evaluate(async (sz) => {
      const s = await import('/src/lib/store.ts');
      s.setTextSize('s-yamada', sz);
    }, size);
  try {
    await openStageHome(1);
    await walkInStore(121000 - YAMADA_START);
    for (const size of ['normal', 'large', 'xlarge']) {
      await setSize(size);
      await go('records');
      await go('home');
      await visible(page.getByLabel(/^ボス はなふぶき/), 'ボスの行');
      await expectTapClear(`ボス・${size}`, true);
    }
  } finally {
    await setSize('normal');
  }
});

await test('51 目じるしを さわると 反応する（data-tapped が ふえる・音は 設定を 守る）。歩行中は 押せない', async () => {
  if (!(await page.evaluate(() => Boolean(window.__audio)))) {
    await page.addInitScript(fakeAudio);
    await page.reload();
    await page.waitForSelector('aside');
  }
  await openStageHome(3);
  const tap = page.locator('[data-stage-tap]');
  const tapped = async () => Number(await tap.getAttribute('data-tapped'));
  assert((await tapped()) === 0, 'はじめから さわった ことに なっている');
  // 音 入：さわると 小さな 鈴を 鳴らそうとする
  await go('me');
  await setPref('音', true);
  await go('home');
  await page.evaluate(() => (window.__audio.notes = 0));
  await btn('風鈴').click();
  await page.waitForFunction(() => document.querySelector('[data-stage-tap]')?.dataset.tapped === '1').catch(() => {
    throw new Error('さわっても data-tapped が かわらない');
  });
  assert((await tap.getAttribute('data-reacting')) === 'true', 'さわっても 反応して いない');
  await page.waitForFunction(() => window.__audio.notes > 0, null, { timeout: 2000 }).catch(() => {
    throw new Error('音が 入なのに 鳴らそうとしない');
  });
  // 反応は しばらくで おわる
  await page.waitForFunction(() => document.querySelector('[data-stage-tap]')?.dataset.reacting === 'false', null, { timeout: 4000 }).catch(() => {
    throw new Error('反応が おわらない');
  });
  // 音 切：さわっても 鳴らさない（反応は する）
  await go('me');
  await setPref('音', false);
  await go('home');
  await page.evaluate(() => (window.__audio.notes = 0));
  await btn('風鈴').click();
  await page.waitForFunction(() => document.querySelector('[data-stage-tap]')?.dataset.tapped === '1').catch(() => {
    throw new Error('音が 切の とき、さわっても 反応しない');
  });
  await page.waitForTimeout(400);
  assert((await page.evaluate(() => window.__audio.notes)) === 0, '音が 切なのに 鳴らそうとした');
  await go('me');
  await setPref('音', true);
  await go('home');
  // 歩行中：目じるしは 押せず（disabled・ロックの 下）、場面も 止まる
  const before = await tapped();
  await page.getByRole('button', { name: /^歩きはじめる/ }).click();
  await visible(dialog('歩きスマホ防止'), '歩きスマホ防止の画面');
  assert(await tap.isDisabled(), '歩行中なのに 目じるしが 押せる');
  assert((await stageInfo()).paused, '歩行中なのに ホームの 場面が 止まっていない');
  const covered = await page.evaluate(() => {
    const r = document.querySelector('[data-stage-tap]').getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !top?.closest('[data-stage-tap]');
  });
  assert(covered, '歩行中なのに 目じるしが ロックの 上に 出ている');
  await tap.click({ force: true, timeout: 1500 }).catch(() => {});
  assert((await tapped()) === before, '歩行中に さわった ことに なった');
  await btn('立ち止まる').click();
  await dialog('歩きスマホ防止').waitFor({ state: 'detached', timeout: 10000 });
  if ((await hash()) !== 'home') await finishResult();
  await go('home');
  await page.locator('[data-stage-tap]:not([disabled])').waitFor({ state: 'attached' }).catch(() => {
    throw new Error('止まった あとも 目じるしが 押せない');
  });
});

/** 動きを へらす ときの ステージの 場面：静かな 絵（data-motion="still"）で、どの 動きも 止まっている */
const expectStageStill = async (label) => {
  await openStageHome(1);
  const info = await stageInfo();
  assert(info.motion === 'still', `${label}：ホームの 場面が ${info.motion}`);
  assert(!info.gimmicks.includes('petals'), `${label}：花びらが 舞っている`);
  await btn('桜の木').click();
  await page.waitForFunction(() => document.querySelector('[data-stage-tap]')?.dataset.tapped === '1');
  const home = await animsOf('[data-stage] *');
  assert(home.every(stillAnim), `${label}：ホームの 場面が 動いている（${JSON.stringify(home.find((a) => !stillAnim(a)))}）`);
  // 歩行中の 場面
  await page.getByRole('button', { name: /^歩きはじめる/ }).click();
  await visible(dialog('歩きスマホ防止'), '歩きスマホ防止の画面');
  await walkSceneIs('still');
  const walkStage = await page.evaluate(() => document.querySelector('[data-stage][data-layout="walk"]')?.dataset.motion);
  assert(walkStage === 'still', `${label}：歩行中の 場面が ${walkStage}`);
  const walking = await animsOf('[data-stage][data-layout="walk"] *');
  assert(walking.every(stillAnim), `${label}：歩行中の 場面が 動いている（${JSON.stringify(walking.find((a) => !stillAnim(a)))}）`);
  await btn('立ち止まる').click();
  await dialog('歩きスマホ防止').waitFor({ state: 'detached', timeout: 10000 });
  // 成果の 画面（戦闘）の 場面
  await openResultWithSteps(2345);
  const battleStage = await page.evaluate(() => document.querySelector('[data-stage][data-layout="battle"]')?.dataset.motion);
  assert(battleStage === 'still', `${label}：戦闘の 場面が ${battleStage}`);
  const battle = await animsOf('[data-stage][data-layout="battle"] *');
  assert(battle.every(stillAnim), `${label}：戦闘の 場面が 動いている（${JSON.stringify(battle.find((a) => !stillAnim(a)))}）`);
  await finishResult();
};

await test('52 動きをへらす（わたしの 設定・端末の 視差効果を減らす）のとき、ステージの ギミックの 動きが 止まる', async () => {
  // 切のときは 動いている（テストが 意味を もつことの 確かめ）
  await openStageHome(1);
  const moving = await animsOf('[data-stage] [data-gimmick] *');
  assert(moving.some((a) => !stillAnim(a) && a.play === 'running'), 'ふだんの ときに ギミックが 動いていない');
  await go('me');
  await setPref('動きをへらす', true);
  try {
    await expectStageStill('わたしの 設定');
  } finally {
    await go('me');
    await setPref('動きをへらす', false);
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  try {
    await expectStageStill('端末の 設定');
  } finally {
    await page.emulateMedia({ reducedMotion: null });
  }
});

await test('53 歩行中に 止まって また 歩いても、ギミックが 消えて 出なおさない（一回きりの 動きを やりなおさない）', async () => {
  await reset();
  await enterSample();
  const walkGimmicks = '[data-stage][data-layout="walk"] [data-gimmick]';
  const opacities = () => page.evaluate((sel) => [...document.querySelectorAll(sel)].map((e) => Number(getComputedStyle(e).opacity)), walkGimmicks);
  await walkMotion(6);
  await visible(dialog('歩きスマホ防止'), '歩きスマホ防止の画面');
  // ふわっと 出おわる（2.5秒）まで 待つ
  await page
    .waitForFunction(
      (sel) => {
        const list = [...document.querySelectorAll(sel)];
        return list.length > 0 && list.every((e) => Number(getComputedStyle(e).opacity) > 0.99);
      },
      walkGimmicks,
      { timeout: 6000 },
    )
    .catch(() => {
      throw new Error('歩行中の ギミックが 出ない');
    });
  const parts = await page.locator('[data-stage][data-layout="walk"] [data-part]').count();
  assert(parts >= 1 && parts <= 12, `歩行中の 粒が ${parts}こ`);
  // 止まる（ゆっくり 止まっている 間に）→ ロックが 外れる（2.5秒）前に また 歩く
  await page.waitForFunction(() => ['stopping', 'stopped'].includes(document.querySelector('[data-walk-scene]')?.dataset.walkScene), null, { timeout: 6000 }).catch(() => {
    throw new Error('歩行中の 場面が 止まらない');
  });
  const again = walkMotion(5);
  await walkSceneIs('moving', 4000);
  const seen = [];
  for (let i = 0; i < 5; i++) {
    seen.push(...(await opacities()));
    await page.waitForTimeout(150);
  }
  await again;
  assert(seen.length > 0 && seen.every((o) => o > 0.95), `また 歩くと ギミックが うすく なった（${seen.map((o) => o.toFixed(2)).join(' ')}）`);
  await dialog('歩きスマホ防止').waitFor({ state: 'detached', timeout: 12000 });
  await page.waitForFunction(() => /^#(adventure-result|home)$/.test(location.hash));
  if ((await hash()) === 'adventure-result') await finishResult();
});

// ---- 登録の さいごの画面 ----
console.log('登録⑨ スマホの許可');

const DRAFT = {
  name: '新井 一郎',
  birthday: { year: 1950, month: 4, day: 1 },
  letter: 'A',
  nickname: 'いちろう',
  gender: 'male',
  heightCm: 165,
  weightKg: 60,
  dailyGoalSteps: 5000,
  shareConsent: { agreed: true, decidedAt: '2026-12-01T00:00:00.000Z' },
};

/** 登録⑨ まで 入れおわった スマホ。init で 許可の仕組みの ちがいを まねる */
const openPermission = async (init) => {
  const phone = await openPhone({ init });
  await phone.evaluate(async (draft) => {
    (await import('/src/lib/store.ts')).resetAll();
    localStorage.setItem('hoho.registrationDraft', JSON.stringify(draft));
    location.hash = 'register-permission';
  }, DRAFT);
  await phone.reload();
  await phone.getByRole('button', { name: 'つぎへ', exact: true }).waitFor({ state: 'visible' });
  return phone;
};
const registered = (phone) => phone.evaluate(async () => (await import('/src/lib/store.ts')).getStore().users.filter((u) => u.name === '新井 一郎').length);

for (const [no, label, asks, init] of [
  ['54', 'iPhone：「許可」を押す案内が出て、許可を 1回だけ 求める', true, () => {
    window.__motionAsked = 0;
    DeviceMotionEvent.requestPermission = () => {
      if (!navigator.userActivation?.isActive) return Promise.reject(new DOMException('ボタン操作が必要', 'NotAllowedError'));
      window.__motionAsked += 1;
      return new Promise((resolve) => setTimeout(() => resolve('granted'), 200));
    };
  }],
  ['55', '許可を求める仕組みの ない Android：出ない画面の 案内をしない', false, () => {
    delete DeviceMotionEvent.requestPermission;
  }],
  ['56', '新しい Android の Chrome：仕組みは あっても 画面は出ないので 案内をしない', false, () => {
    DeviceMotionEvent.requestPermission = () => Promise.resolve('granted');
  }],
]) {
  await test(`${no} 登録⑨ ${label}。続けて 2回 押しても 1人だけ 登録する`, async () => {
    const phone = await openPermission(init);
    try {
      await visible(phone.getByText(asks ? /「許可」を押してください/ : /「つぎへ」を押すと/), '登録⑨ の案内');
      assert((await phone.getByText(/「許可」を押してください/).count()) === (asks ? 1 : 0), '許可の案内の 出し分けが ちがう');
      const next = phone.getByRole('button', { name: 'つぎへ', exact: true });
      if (asks) {
        // 許可は ボタン操作の中でしか 求められないので、本当に 押す。返事を 待っている間に もう一度 押す
        await next.click();
        await next.evaluate((b) => b.click()).catch(() => {});
      } else {
        await next.evaluate((b) => {
          b.click();
          b.click();
        });
      }
      await phone.waitForFunction(() => location.hash === '#register-ready');
      await phone.waitForTimeout(300);
      const count = await registered(phone);
      assert(count === 1, `${count}人 登録された`);
      if (asks) assert((await phone.evaluate(() => window.__motionAsked)) === 1, '許可を 1回だけ 求めていない');
    } finally {
      await phone.close();
    }
  });
}

/** ブラウザの 上下の 帯で 短くなった スマホの 画面（iPhone 14・小さい Android・iPhone SE） */
const SHORT_PHONES = [
  [390, 664],
  [360, 640],
  [375, 553],
];

await test('57 短い スマホの 画面でも、ホームの「あと ○歩」・同意の 説明・歩行中の 案内が 切れずに 見える', async () => {
  const phone = await openPhone();
  // 大きさを かえた あとの 描きなおしを 待ってから 測る
  const settle = () => phone.evaluate(() => new Promise((r) => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(r)), 100)));
  try {
    for (const [width, height] of SHORT_PHONES) {
      await phone.setViewportSize({ width, height });
      const at = `${width}×${height}`;
      // ホーム：文字の大きさ3つ × ふだん・5けたの日。数字は 下の タブより 上、台の はばの 中
      for (const size of ['normal', 'large', 'xlarge']) {
        for (const add of [0, 12000]) {
          await phone.evaluate(
            async ([sz, n]) => {
              const s = await import('/src/lib/store.ts');
              location.hash = 'records';
              s.resetAll();
              s.loginAs('s-yamada');
              s.setTextSize('s-yamada', sz);
              if (n > 0) {
                s.recordSteps('s-yamada', n);
                s.finishAdventure('s-yamada');
              }
              location.hash = 'home';
            },
            [size, add],
          );
          await phone.getByLabel('今日の歩数').getByText(add ? '15,210' : '1,790').first().waitFor({ state: 'visible' });
          await settle();
          const m = await phone.evaluate(() => {
            const row = document.querySelector('[class*="leftSteps"]');
            const range = document.createRange();
            range.selectNodeContents(row);
            const text = range.getBoundingClientRect();
            const card = row.closest('section');
            const inner = card.getBoundingClientRect().right - parseFloat(getComputedStyle(card).paddingRight);
            const bar = document.querySelector('[data-next-hp] [data-hp-left]').getBoundingClientRect();
            const hit = ['img[data-hero]', '[class*="pointWindow"]', '[class*="statusWindow"]', '[aria-label^="いまいる所"]'].filter((sel) => {
              const o = document.querySelector(sel).getBoundingClientRect();
              return bar.left < o.right - 1 && o.left < bar.right - 1 && bar.top < o.bottom - 1 && o.top < bar.bottom - 1;
            });
            return { over: row.getBoundingClientRect().bottom - document.querySelector('nav').getBoundingClientRect().top, wide: text.right - inner, hit };
          });
          const label = `${at}・${size}・${add ? '5けた' : 'ふだん'}`;
          assert(m.over <= 2, `${label}：歩数が タブに ${Math.round(m.over)}px かくれる`);
          assert(m.wide <= 0, `${label}：歩数が 台から ${Math.round(m.wide)}px はみ出す`);
          assert(m.hit.length === 0, `${label}：次の敵の バーが 重なる（${m.hit}）`);
        }
      }
      // 同意：ボタンを 押す 前に、見せないもの・いつでも やめられること まで 読める
      await phone.evaluate(async () => {
        const s = await import('/src/lib/store.ts');
        s.resetAll();
        location.hash = 'register-share';
      });
      const note = phone.getByText('いつでも やめられます');
      await note.waitFor({ state: 'visible' });
      await settle();
      const gap = (await phone.getByRole('button', { name: '見せてよい' }).boundingBox()).y - (await note.boundingBox()).y - (await note.boundingBox()).height;
      assert(gap >= 0, `${at}：同意の 説明が ボタンの下に ${Math.round(-gap)}px かくれる`);
      const yes = await phone.getByRole('button', { name: '見せてよい' }).boundingBox();
      const no = await phone.getByRole('button', { name: '今は見せない' }).boundingBox();
      assert(Math.abs(yes.width - no.width) < 1 && Math.abs(yes.height - no.height) < 1, `${at}：2つの ボタンの 大きさが ちがう`);
    }
    // 歩行中：札が つぶれず、下の 案内まで 1画面に おさまる
    await phone.evaluate(async () => {
      const s = await import('/src/lib/store.ts');
      s.resetAll();
      s.loginAs('s-yamada');
      location.hash = 'home';
    });
    await phone.getByLabel('今日の歩数').waitFor({ state: 'visible' });
    await walkMotion(6, {}, phone);
    const lock = phone.getByRole('dialog', { name: '歩きスマホ防止' });
    await lock.waitFor({ state: 'visible' });
    for (const [width, height] of SHORT_PHONES) {
      await phone.setViewportSize({ width, height });
      await settle();
      const m = await lock.evaluate((el) => ({ hidden: el.scrollHeight - el.clientHeight, pill: el.firstElementChild.offsetHeight }));
      assert(m.hidden <= 0, `${width}×${height}：歩行中の 画面が ${m.hidden}px はみ出す`);
      assert(m.pill >= 44, `${width}×${height}：札が ${m.pill}px に つぶれる`);
    }
  } finally {
    await phone.close();
  }
});

await test('58 アイコンから開いた直後（URL に # が ない）でも、歩いて 止まると 成果が 出る。もどっても ログイン前の 画面に ならない', async () => {
  await reset();
  await enterSample();
  // ホーム画面の アイコンから 開いた ときと 同じ、# の ない URL で 開きなおす
  await page.goto('about:blank');
  await page.goto(BASE);
  await page.getByLabel('今日の歩数').waitFor({ state: 'visible' });
  assert((await hash()) === '', '# が ついている');
  await walkMotion(8);
  await visible(dialog('歩きスマホ防止'), '歩きスマホ防止の画面');
  await waitHash('adventure-result');
  await finishResult();
  await page.evaluate(() => history.go(-(history.length - 2)));
  await page.waitForFunction(() => location.hash === '');
  await page.getByLabel('今日の歩数').waitFor({ state: 'visible' });
});

// ---- 使い方・季節の おだい・図鑑・称号（S-01・S-02・S-16・S-17）----
console.log('使い方・おだい・図鑑・称号');

const NEW_PERSON = { name: '新井 一郎', birthday: { year: 1950, month: 4, day: 1 }, letter: 'A', nickname: 'いちろう', gender: 'male', heightCm: 165, weightKg: 60, dailyGoalSteps: 5000 };
/** はじめて 登録した人で ログインした ところから */
const enterNewPerson = async () => {
  await go('start');
  await page.evaluate(async (p) => {
    const s = await import('/src/lib/store.ts');
    s.resetAll();
    s.registerAppUser(p, true);
  }, NEW_PERSON);
};
/** いまの人の 記録を 日付ごとに 入れて 歩かせる（{ 何日前: 歩数 }）。成果は 見おわった ことに する */
const walkOn = (byDaysAgo) =>
  page.evaluate(async (list) => {
    const s = await import('/src/lib/store.ts');
    const id = s.getStore().sessionUserId;
    for (const [ago, steps] of Object.entries(list)) {
      const d = new Date();
      s.recordSteps(id, steps, new Date(d.getFullYear(), d.getMonth(), d.getDate() - Number(ago), 12));
    }
    s.finishAdventure(id);
  }, byDaysAgo);
const playState = () =>
  page.evaluate(async () => {
    const s = await import('/src/lib/store.ts');
    const p = await import('/src/lib/play.ts');
    const u = s.findUser(s.getStore().sessionUserId);
    return { ...p.playOf(u), balance: p.pointBalance(u) };
  });
const card = () => page.locator('[data-card]').getAttribute('data-card');
const invite = () => dialog('使い方の 案内');

await test('70 使い方の 案内：はじめての人の ホームで 1回だけ。「あとで」を 押すと 次からは 出ない。歩いた人・見本の人には 出ない', async () => {
  await enterNewPerson();
  await go('home');
  await visible(invite(), '使い方の 案内');
  await btn('あとで').click();
  await invite().waitFor({ state: 'detached' });
  await go('records');
  await go('home');
  await visible(page.getByLabel('今日の歩数'), 'ホーム');
  assert((await invite().count()) === 0, '2回目も 案内が 出ている');
  await enterNewPerson();
  await walkOn({ 0: 200 });
  await go('home');
  await visible(page.getByLabel('今日の歩数'), 'ホーム');
  assert((await invite().count()) === 0, '歩いたことの ある 人に 案内が 出ている');
  await reset();
  await enterSample();
  assert((await invite().count()) === 0, '見本の人に 案内が 出ている');
});

await test('71 使い方：案内からは「準備が できました」と 重ならない 4枚。「戻る」で 前の 1枚、さいごの ボタンで ホームへ', async () => {
  await enterNewPerson();
  await go('home');
  await btn('使い方を 見る').click();
  await waitHash('tutorial');
  const seen = [await card()];
  for (let i = 0; i < 3; i++) {
    await btn('つぎへ').click();
    seen.push(await card());
  }
  assert(seen.join() === 'result,open,treasure,together', `出た 順：${seen}`);
  await btn('戻る').click();
  assert((await card()) === 'treasure', '「戻る」で 前の 1枚に もどらない');
  await btn('つぎへ').click();
  assert((await btn('とばす').count()) === 0, 'さいごの 1枚に「とばす」が ある');
  await btn('冒険を はじめる').click();
  await waitHash('home');
  assert((await invite().count()) === 0, '見おわったのに 案内が 出ている');
});

await test('72 使い方：「わたし」から 6枚を 何度でも 見られて、いつでも とばせる', async () => {
  await reset();
  await enterSample();
  for (const skipAt of [0, 2]) {
    await go('me');
    await btnLike(/使い方を 見る/).click();
    await waitHash('tutorial');
    assert((await card()) === 'walk', 'はじめの 1枚が ちがう');
    for (let i = 0; i < skipAt; i++) await btn('つぎへ').click();
    await btn('とばす').click();
    await waitHash('me');
  }
  await btnLike(/使い方を 見る/).click();
  for (let i = 0; i < 5; i++) await btn('つぎへ').click();
  await btn('おわる').click();
  await waitHash('me');
  await btnLike(/使い方を 見る/).click();
  await btn('戻る').click();
  await waitHash('me');
});

await test('73 季節の おだい：達成した ごほうびを 自分で 受け取る。続けて 2回 押しても 1回分で、しるしも 消える', async () => {
  await enterNewPerson();
  await go('together');
  assert((await page.locator('[data-news-mark]').count()) === 0, 'まだ 何も ないのに しるしが ある');
  await page.evaluate(async () => {
    const q = await import('/src/lib/quests.ts');
    const { dayKey } = await import('/src/lib/dates.ts');
    const today = dayKey(new Date());
    // 運営者が 足した おだいも 同じ所に 混ざる
    q.provideQuests([{ id: 'e2e-op', title: '商店街の 日', note: '', start: today, end: q.shiftDay(today, 3), goal: { kind: 'steps', steps: 500 }, reward: { points: 40 } }, { id: 'こわれた おだい' }]);
  });
  await walkOn({ 0: 600 });
  await visible(page.getByRole('navigation').locator('button', { hasText: 'みんな' }).locator('[data-news-mark]'), 'みんなの しるし');
  await go('together-quests');
  const quest = page.locator('[data-quest="e2e-op"]');
  await visible(quest.getByText('いま 600歩'), 'いまの 歩数');
  const before = (await playState()).balance;
  await btn('商店街の 日の ごほうびを 受け取る').evaluate((b) => {
    b.click();
    b.click();
  });
  await visible(dialog('受け取った ごほうび').getByText('＋40 ポイント'), '受け取った 窓');
  await btn('とじる').click();
  await visible(quest.getByText('受け取りました'), '受け取った しるし');
  const after = await playState();
  assert(after.balance === before + 40, `ポイントが ${before} → ${after.balance}`);
  assert(after.points.filter((e) => e.ref === 'e2e-op').length === 1, '二重に 受け取っている');
  await btn('戻る').click();
  await waitHash('together');
});

await test('74 季節の おだい：1日も 歩いていない 人にも いまの おだいが 出て、終わった おだいを 責めない', async () => {
  await enterNewPerson();
  await go('together-quests');
  await visible(page.getByRole('region', { name: 'いまの おだい' }).locator('[data-quest]'), 'いまの おだい');
  assert((await btnLike(/受け取る/).count()) === 0, '達成していないのに 受け取れる');
  const text = await page.locator('main').innerText();
  assert(!/失敗|できません|ざんねん|残念|終了|あと \d+日/.test(text), 'せかす・責める ことばが ある');
});

await test('75 図鑑：道の ページを 開いて、会った 敵の 一言を 見る。会っていない レアは 名前も 絵も 出ない', async () => {
  await enterNewPerson();
  await walkOn({ 0: 750 });
  await go('treasure-zukan');
  await visible(page.getByText('会えた 敵 1体 ／ 100体'), '会えた 数');
  await btnLike(/^はなあかりの小道/).click();
  const cells = page.locator('[data-zukan]');
  await cells.first().waitFor({ state: 'visible' });
  assert((await cells.count()) === 14, `${await cells.count()}体 出ている`);
  assert((await page.locator('[data-yet]').count()) === 13, 'まだの 数が ちがう');
  const html = await page.locator('main').innerHTML();
  assert(!/どんぶらこ|donburako/.test(html), '会っていない レアの 名前か 絵が 出ている');
  await visible(page.getByText('？？？'), 'レアの ？？？');
  const met = page.locator('button[data-zukan]');
  await met.click();
  await visible(page.getByRole('dialog').getByText('1回 会いました'), '敵の 窓');
  await btn('とじる').click();
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  await btn('戻る').click();
  await visible(page.getByText('会えた 敵 1体 ／ 100体'), '表紙');
  await btn('戻る').click();
  await waitHash('treasure');
});

await test('76 図鑑：道の ふつう 12体が そろうと かざり糸を 1回だけ 受け取れて、「ぼうし」の ページに のる', async () => {
  await enterNewPerson();
  await walkOn({ 0: 12000 });
  await go('treasure');
  await visible(page.getByRole('navigation').locator('button', { hasText: 'たから' }).locator('[data-news-mark]'), 'たからの しるし');
  await go('treasure-zukan');
  await btnLike(/^はなあかりの小道/).click();
  await btn('さくらの かざり糸を 受け取る').evaluate((b) => {
    b.click();
    b.click();
  });
  await visible(dialog('受け取った ごほうび'), '受け取った 窓');
  await btn('とじる').click();
  await visible(page.getByText('受け取りました', { exact: true }), '受け取った しるし');
  assert((await playState()).gains.filter((g) => g.id === 'zukan:road-1').length === 1, '二重に 受け取っている');
  await btn('戻る').click();
  await btnLike(/^ぼうし/).click();
  await visible(page.locator('button[data-zukan="hat-sakura"]'), 'ぼうしの ページの さくら');
  await page.locator('button[data-zukan="hat-sakura"]').click();
  await visible(page.getByRole('dialog', { name: 'さくらの かざり糸' }), 'ものの 窓');
  await btn('とじる').click();
});

await test('77 図鑑：100体に 会った人でも、どの ページも すぐ 開く（1ページの 絵は 14体まで）', async () => {
  await enterNewPerson();
  await walkOn({ 0: 960000 });
  await go('treasure-zukan');
  for (const name of ['はなあかりの小道', 'わかばの田んぼ道', 'ゆうすずみ商店街', 'うみかぜの浜', 'みのりの里山', 'ゆきあかりの縁側', 'めぐりの丘', '年こしの峠']) {
    const ms = await btnLike(new RegExp(`^${name}`)).evaluate(async (b) => {
      const at = performance.now();
      b.click();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return performance.now() - at;
    });
    const n = await page.locator('[data-zukan]').count();
    assert(n === (name === '年こしの峠' ? 2 : 14), `${name}：${n}体`);
    assert(ms < 1000, `${name}：開くのに ${Math.round(ms)}ミリ秒`);
    await btn('戻る').click();
  }
});

await test('78 称号：歩いた その日に 1つめ。開くと「新しい」が 消え、もらったことが 記録に 残る', async () => {
  await enterNewPerson();
  await walkOn({ 0: 150 });
  await go('records');
  await visible(btnLike(/^称号 ?新しい/), '称号の 行の「新しい」');
  await btnLike(/^称号/).click();
  await waitHash('records-titles');
  await visible(page.getByRole('region', { name: '新しく もらった 称号' }).getByText('はじめの 一歩'), 'はじめの 称号');
  await visible(page.getByText('いま 1日 ／ 3日'), 'まだの 称号の いま');
  assert((await page.getByRole('region', { name: 'これからの 称号' }).locator('[data-title]').count()) === 3, 'はじめに 出る まだの 称号は 3つ');
  await btn('ほかの 称号も 見る').click();
  assert((await page.getByRole('region', { name: 'これからの 称号' }).locator('[data-title]').count()) > 20, 'ほかの 称号が 出ない');
  await btn('戻る').click();
  await waitHash('records');
  assert((await btnLike(/^称号 ?新しい/).count()) === 0, '見たのに「新しい」が 残っている');
  assert((await page.getByRole('navigation').locator('button', { hasText: '記録' }).locator('[data-news-mark]').count()) === 0, '見たのに しるしが 残っている');
  assert('ippo' in (await playState()).titles, 'もらった 称号が 残っていない');
});

await test('79 使い方・おだい・図鑑・称号：短い スマホでも 横に はみ出さず、ボタンは 56px 以上（文字の大きさ 3つ）', async () => {
  const phone = await openPhone();
  try {
    for (const [width, height] of SHORT_PHONES) {
      await phone.setViewportSize({ width, height });
      for (const size of ['normal', 'large', 'xlarge']) {
        for (const route of ['tutorial', 'together-quests', 'treasure-zukan', 'records-titles']) {
          await phone.evaluate(
            async ([sz, r]) => {
              const s = await import('/src/lib/store.ts');
              s.setTextSize('s-yamada', sz);
              location.hash = r;
            },
            [size, route],
          );
          await phone.waitForTimeout(120);
          const m = await phone.evaluate(() => {
            const all = [...document.querySelectorAll('main section *')].filter((e) => !e.closest('[aria-hidden="true"], [class*="picBox"]'));
            const wide = all.filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5).map((e) => e.className);
            const low = [...document.querySelectorAll('main button')].filter((b) => b.getBoundingClientRect().height < 55.5).map((b) => b.innerText);
            return { wide, low };
          });
          const at = `${route} ${width}×${height} ${size}`;
          assert(m.wide.length === 0, `${at}：はみ出し ${m.wide.slice(0, 2)}`);
          assert(m.low.length === 0, `${at}：低い ボタン ${m.low}`);
        }
      }
    }
    // 使い方は どの 1枚も「つぎへ」が 画面の 中に ある
    await phone.evaluate(() => (location.hash = 'tutorial'));
    const nextButton = phone.getByRole('button', { name: 'つぎへ', exact: true });
    for (let i = 0; i < 5; i++) {
      const box = await nextButton.boundingBox();
      assert(box.y + box.height <= 553, `${i + 1}枚め：「つぎへ」が 画面の 外`);
      await nextButton.click();
    }
  } finally {
    await phone.close();
  }
});

// ---- みんな：ともだち・歩く会・ありがとう（S-03・S-04・S-05）----
console.log('ともだち・歩く会・ありがとう');

/** 見本の 番号（ともだち・会）。画面と 同じ 決まりの ファイルから 読む */
const socialCodes = () =>
  page.evaluate(async () => {
    const d = await import('/src/lib/socialDemo.ts');
    const r = await import('/src/lib/socialRules.ts');
    return { friend: d.DEMO_FRIEND.number, sakura: d.DEMO_CLUBS[0].number, noClub: r.codeFrom('99999999', 'club') };
  });
/** 山田 花子さんで はじめから。number を わたすと ともだち番号も 作っておく（見本の ともだちが 入る） */
const enterTogether = async (route, { number = true } = {}) => {
  await reset();
  await enterSample();
  if (number) {
    await go('together-friends');
    await btn('ともだち番号を 作る').click();
    await visible(btn('番号を 見せる'), 'ともだちの 一覧');
  }
  await go(route);
};
const typeCode = async (code) => {
  for (const d of code) await page.getByRole('group', { name: '数字' }).getByRole('button', { name: d, exact: true }).click();
};
const heading = (name) => page.getByRole('heading', { name, exact: true });

await test('80 みんな：4つの 入口から それぞれの 画面へ 進み、戻れる。見本だと 分かる 札が 出る', async () => {
  await enterTogether('together', { number: false });
  await visible(page.getByText('見本の 相手です'), '見本の 札');
  for (const [name, id, title] of [
    [/^ともだち/, 'together-friends', '番号を 教え合って つながります'],
    [/^いっしょに 歩く会/, 'together-community', 'いっしょに 歩く会'],
    [/^ありがとう/, 'together-thanks', 'とどいた ありがとう'],
  ]) {
    await btnLike(name).click();
    await waitHash(id);
    await visible(heading(title), title);
    await visible(page.getByText('見本の 相手です'), `${title} の 見本の 札`);
    await btn('戻る').click();
    await waitHash('together');
  }
  await btnLike(/^季節の おだい/).click();
  await waitHash('together-quests');
  await go('together-thanks');
  await btn('ともだちと つながる').click();
  await waitHash('together-friends');
});

await test('81 ともだち：番号を 作る・見せる・作りなおす。申しこみを 受ける／受けないを 切りかえられる', async () => {
  await enterTogether('together-friends', { number: false });
  await visible(page.getByRole('region', { name: '相手に 見えないもの' }).getByText('お名前・歩数・体の 記録'), '見えないもの');
  await btn('ともだち番号を 作る').click();
  const shown = async () => {
    await visible(heading('わたしの 番号'), 'わたしの 番号');
    const code = (await page.locator('main p[aria-label]').first().getAttribute('aria-label')).replaceAll(' ', '');
    assert(/^\d{9}$/.test(code), `番号が 9けたでない：${code}`);
    return code;
  };
  await btn('番号を 見せる').click();
  const first = await shown();
  await btn('おわる').click();
  await btn('設定').click();
  const accepts = btnLike(/^申しこみ/);
  assert((await accepts.getAttribute('aria-pressed')) === 'true', 'はじめは 受ける');
  await accepts.click();
  await visible(page.locator('button[aria-pressed=false]', { hasText: '受けない' }), '受けない');
  await btn('番号を 作りなおす').click();
  await dialog('番号を 作りなおす 確認').getByRole('button', { name: 'もどる' }).click();
  await btn('番号を 作りなおす').click();
  await btn('作りなおす').click();
  const second = await shown();
  assert(first !== second, '作りなおしても 同じ 番号');
});

await test('82 ともだち：番号を 入れて 申しこむ。打ちまちがい・会の番号・自分の番号は その場で 分かり、送ったあとは 相手が いるかを 言わない', async () => {
  await enterTogether('together-friends');
  const codes = await socialCodes();
  const mine = await page.evaluate(async () => (await import('/src/lib/social.ts')).getSocial().home.number);
  await btn('番号を 入れる').click();
  assert(await btn('申しこむ').isDisabled(), '9けた そろう前に 押せる');
  const clear = async () => {
    for (let i = 0; i < 9; i++) await btn('1つ 消す').click();
  };
  const wrong = codes.friend.slice(0, 8) + ((Number(codes.friend[8]) + 1) % 10);
  for (const [code, text] of [
    [wrong, '番号が ちがうようです'],
    [codes.sakura, /これは 会の 番号です/],
    [mine, /これは あなたの 番号です/],
  ]) {
    await typeCode(code);
    await btn('申しこむ').click();
    await visible(page.getByText(text), String(text));
    await clear();
  }
  await page.keyboard.type(codes.friend);
  await btn('申しこむ').click();
  await visible(heading('送りました'), '送りました');
  await visible(page.getByText(/番号の人が いないときや/), 'いるか いないかは 言わない');
  await btn('おわる').click();
  await btn('設定').click();
  await btnLike(/^送った 申しこみ/).click();
  await visible(page.getByText(codes.friend.replace(/(...)(...)(...)/, '$1 $2 $3')), '送った 番号');
  // 見本の 相手は、少しして 承知する
  await page.waitForTimeout(3200);
  await go('together');
  await go('together-friends');
  await visible(btnLike(/^よしえ/), 'つながった 見本の 人');
});

await test('83 申しこみ：入口に しるしが 出て、相手の すがたを 見てから「つながる」「ことわる」を 選べる', async () => {
  await enterTogether('together');
  await visible(btnLike(/^ともだち.*申しこみが 1件/), '入口の しるし');
  assert((await btnLike(/^ともだち/).locator('[data-news-mark]').count()) === 1, 'アイコンの しるしが ない');
  await btnLike(/^ともだち/).click();
  await btnLike(/^とみこ/).click();
  await visible(page.getByRole('region', { name: 'とみこさんの すがた' }).getByText('レベル 6'), '相手の レベル');
  await btn('つながる').click();
  await visible(page.getByText('とみこさんと ともだちに なりました'), 'つながりました');
  await btn('おわる').click();
  await visible(page.getByRole('region', { name: 'ともだちの 一覧' }).getByRole('button', { name: /^とみこ/ }), '一覧に 入る');
  await enterTogether('together-friends');
  await btnLike(/^とみこ/).click();
  await btn('ことわる').click();
  await visible(heading('ともだち'), '一覧に もどる');
  assert((await btnLike(/^とみこ/).count()) === 0, 'ことわった人が 残っている');
});

await test('84 ともだち：やめる・受け取らない・運営に 知らせる・元に 戻す。どれも 相手には 知らせない', async () => {
  await enterTogether('together-friends');
  await btnLike(/^まさお/).click();
  await btn('ともだちを やめる').click();
  await dialog('ともだちを やめる 確認').getByRole('button', { name: 'もどる' }).click();
  await btn('ともだちを やめる').click();
  await btn('やめる').click();
  await visible(page.getByText('まさおさんには 知らせていません'), '知らせていない');
  await btn('おわる').click();
  assert((await btnLike(/^まさお/).count()) === 0, 'やめた人が 残っている');

  await btnLike(/^ふみえ/).click();
  await btn('もう 受け取らない').click();
  await btn('運営の人にも 知らせる').click();
  assert(await btn('知らせて 受け取らない').isDisabled(), '理由を 選ぶ前に 押せる');
  await page.getByRole('radio', { name: '呼び名が いや' }).click();
  await btn('知らせて 受け取らない').click();
  await visible(page.getByText(/運営の 人には 知らせました/), '運営に 知らせた');
  await btn('おわる').click();
  assert((await btnLike(/^ふみえ/).count()) === 0, '受け取らない人が 一覧に いる');

  await btnLike(/^きよし/).click();
  await btn('もう 受け取らない').click();
  await btn('受け取らない').click();
  await visible(page.getByText('きよしさんには 知らせていません'), '知らせていない');
  await btn('おわる').click();
  await btn('設定').click();
  await btnLike(/^受け取らない人.*2人/).click();
  await btn('きよしさんを 元に 戻す').click();
  await page.waitForFunction(() => !document.querySelector('[aria-label="きよしさんを 元に 戻す"]'));
  await visible(btn('ふみえさんを 元に 戻す'), 'もう 1人は そのまま');
  // 受け取らない人の ありがとうは 出ない
  await go('together-thanks');
  await visible(btnLike(/^きよしさんから/), 'きよしさんの ありがとう');
  assert((await btnLike(/^ふみえさんから/).count()) === 0, '受け取らない人の ありがとうが 出ている');
});

await test('85 ありがとう：とどいた ことばを 見ると しるしが 消える。決まった ことばだけを 送り、同じ人には 1日 3回まで', async () => {
  await enterTogether('together');
  await visible(btnLike(/^ありがとう.*あたらしく 2つ/), '入口の しるし');
  await btnLike(/^ありがとう/).click();
  await visible(page.getByText('あたらしい', { exact: true }), 'あたらしい の しるし');
  assert((await page.getByText('あたらしい', { exact: true }).count()) === 2, 'あたらしい の しるしが 2つ 出ない');
  await btn('戻る').click();
  await waitHash('together');
  await visible(btnLike(/^ありがとう.*ことばを 送る・見る/), 'しるしが 消える');
  await btnLike(/^ありがとう/).click();
  assert((await page.locator('main input, main textarea, main [contenteditable]').count()) === 0, '自由に 書ける 欄が ある');
  await btn('ありがとうを 送る').click();
  await visible(page.getByText('きょうは あと 10回 送れます'), '残りの 数');
  for (let i = 1; i <= 3; i++) {
    await btnLike(/^まさお/).click();
    assert(await btn('送る').isDisabled(), 'ことばを 選ぶ前に 送れる');
    assert((await page.getByRole('radio').count()) === 6, 'ことばが 6つでない');
    await page.getByRole('radio', { name: 'おつかれさま' }).click();
    await btn('送る').click();
    await visible(page.getByText('まさおさんに 送りました'), '送りました');
    await visible(page.getByText(`きょうは あと ${10 - i}回 送れます`), '残りの 数');
    await btn('ほかの人にも 送る').click();
  }
  await btnLike(/^まさお/).click();
  await page.getByRole('radio', { name: 'ありがとう' }).click();
  await btn('送る').click();
  await visible(page.getByText(/この人には きょう 3回 送りました/), '1人に 3回まで');
});

await test('86 歩く会：見えるものを 見てから 入り、みんなの 歩いた分で てまりが できると いっしょに 喜ぶ。ひとりずつの 歩数は 出ない', async () => {
  await enterTogether('together-community');
  await btn('会を さがす').click();
  await btnLike(/^さくらの会/).click();
  await visible(page.getByRole('region', { name: '相手に 見えないもの' }).getByText('ひとりずつの 歩数'), '見えないもの');
  // ここまでに 歩いた分は 数えない
  await btn('入る').click();
  await visible(page.getByText('47,000歩'), '入った ときの 合計');
  await btnLike(/^なかま.*3人/).click();
  await visible(btnLike(/^はるえ.*レベル 8/), 'なかま');
  const members = await page.locator('main').innerText();
  assert(!/\d歩|位|番目/.test(members), `なかまの 一覧に 歩数や 順位が ある：${members}`);
  await btn('戻る').click();
  await btn('会の 番号を 見せる').click();
  await visible(heading('さくらの会の 番号'), '会の 番号');
  await btn('おわる').click();
  await page.evaluate(async () => (await import('/src/lib/store.ts')).recordSteps('s-yamada', 2345));
  await go('together');
  await visible(btnLike(/^いっしょに 歩く会.*てまり 1つ 完成/), '入口の しるし');
  await btnLike(/^いっしょに 歩く会/).click();
  await visible(heading('てまりが できました'), 'お祝い');
  await btn('つぎの てまりへ').click();
  await visible(page.getByText('できた てまり 1つ'), 'できた 数');
  // みんなへの ありがとうは 1日 1回
  for (const text of ['送りました', /きょうの 分は ぜんぶ 送りました/]) {
    await btn('みんなに ありがとう').click();
    await page.getByRole('radio', { name: 'おめでとう' }).click();
    await btn('送る').click();
    await visible(typeof text === 'string' ? heading(text) : page.getByText(text), String(text));
    await (typeof text === 'string' ? btn('おわる') : btn('戻る')).click();
  }
  await btn('会を ぬける').click();
  await dialog('会を ぬける 確認').getByRole('button', { name: 'もどる' }).click();
  await btn('会を ぬける').click();
  await btn('ぬける').click();
  await visible(btn('会を さがす'), '会の はじめに もどる');
});

await test('87 歩く会：新しく 作ると 3人 そろうまで 数えない。番号の まちがいは その場で 分かる', async () => {
  await enterTogether('together-community');
  const codes = await socialCodes();
  await btn('番号で 入る').click();
  for (const [code, text] of [
    [codes.friend, /これは ともだち番号です/],
    [codes.noClub, 'この 番号の 会は ありません'],
  ]) {
    await typeCode(code);
    await btn('つぎへ').click();
    await visible(page.getByText(text), String(text));
    for (let i = 0; i < 9; i++) await btn('1つ 消す').click();
  }
  await typeCode(codes.sakura);
  await btn('つぎへ').click();
  await visible(heading('さくらの会に 入りますか？'), '入る前の 確かめ');
  await btn('戻る').click();
  await btn('戻る').click();
  await btn('新しく 作る').click();
  assert(await btn('つぎへ').isDisabled(), '名前を 選ぶ前に 進める');
  await page.getByRole('radio', { name: 'こもれびの会' }).click();
  await btn('つぎへ').click();
  await page.getByRole('radio', { name: '15万歩で 1つ' }).click();
  await btn('つぎへ').click();
  assert(await btn('つぎへ').isDisabled(), 'だれが 入れるか 選ぶ前に 進める');
  await page.getByRole('radio', { name: '番号を 知る人だけ' }).click();
  await btn('つぎへ').click();
  await visible(page.getByText('15万歩で 1つ・番号を 知る人だけ'), '確かめ');
  await btn('作って 入る').click();
  await visible(page.getByText('あと 2人で はじまります'), '3人 そろうまで');
  await page.evaluate(async () => (await import('/src/lib/store.ts')).recordSteps('s-yamada', 1200));
  await go('together');
  await go('together-community');
  await visible(page.getByText('あと 2人で はじまります'), '1人の 間は 歩数を 出さない');
  assert(!/1,200/.test(await page.locator('main').innerText()), '1人の 歩数が 出ている');
  await btn('会の 番号を 見せる').click();
  await visible(heading('こもれびの会の 番号'), '会の 番号');
});

await test('88 ともだち・歩く会・ありがとう：短い スマホでも 横に はみ出さず、ボタンは 56px 以上（文字の大きさ 3つ）', async () => {
  const phone = await openPhone();
  const tap = (name) => phone.getByRole('button', typeof name === 'string' ? { name, exact: true } : { name }).first().click();
  const pick = (name) => phone.getByRole('radio', { name }).click();
  /** [画面, 押す順]。押すたびに 測る */
  const PATHS = [
    ['together', []],
    ['together-friends', ['番号を 見せる', 'おわる', '番号を 入れる', '戻る', /^とみこ/, '戻る', /^ふみえ/, 'もう 受け取らない', '運営の人にも 知らせる', '戻る', '戻る', '設定', /^送った 申しこみ/, '戻る', /^受け取らない人/]],
    ['together-thanks', ['ありがとうを 送る', /^まさお/]],
    ['together-community', ['番号で 入る', '戻る', '新しく 作る', () => pick('さくらの会'), 'つぎへ', 'つぎへ', () => pick('だれでも'), 'つぎへ', '戻る', '戻る', '戻る', '戻る', '会を さがす', /^さくらの会/]],
  ];
  try {
    await phone.evaluate(async () => {
      const { socialAct } = await import('/src/lib/social.ts');
      await socialAct('s-yamada', 'number', { p_action: 'create' });
    });
    for (const [width, height] of SHORT_PHONES) {
      await phone.setViewportSize({ width, height });
      for (const size of ['normal', 'large', 'xlarge']) {
        await phone.evaluate(async (sz) => (await import('/src/lib/store.ts')).setTextSize('s-yamada', sz), size);
        for (const [route, steps] of PATHS) {
          await phone.evaluate((r) => (location.hash = r), route);
          await phone.waitForTimeout(80);
          for (const step of [null, ...steps]) {
            if (typeof step === 'function') await step();
            else if (step) await tap(step);
            const m = await phone.evaluate(() => {
              const all = [...document.querySelectorAll('main section *')].filter((e) => !e.closest('[aria-hidden="true"]'));
              const wide = all.filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5).map((e) => e.className);
              // ボタンの 文字が ふちから はみ出して いないか
              const tight = [...document.querySelectorAll('main button')].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.innerText);
              const low = [...document.querySelectorAll('main button')].filter((b) => b.getBoundingClientRect().height < 55.5).map((b) => b.innerText || b.ariaLabel);
              return { wide, tight, low };
            });
            const at = `${route} ${step ?? ''} ${width}×${height} ${size}`;
            assert(m.wide.length === 0, `${at}：はみ出し ${m.wide.slice(0, 2)}`);
            assert(m.tight.length === 0, `${at}：文字が ボタンから 出る ${m.tight}`);
            assert(m.low.length === 0, `${at}：低い ボタン ${m.low}`);
          }
        }
      }
    }
  } finally {
    await phone.close();
  }
});

await test('89 歩く会：動きを 減らす 設定では お祝いも 止まる。はじめの状態に もどすと 見本の ともだちと 会も 消える', async () => {
  await enterTogether('together-community');
  await btn('会を さがす').click();
  await btnLike(/^さくらの会/).click();
  await btn('入る').click();
  await visible(page.getByText('47,000歩'), '会に 入った');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  try {
    await page.evaluate(async () => (await import('/src/lib/store.ts')).recordSteps('s-yamada', 2345));
    await go('together');
    await go('together-community');
    await visible(heading('てまりが できました'), 'お祝い');
    const moving = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.target?.closest?.('main') && a.effect.getComputedTiming().duration > 20).length);
    assert(moving === 0, `動いている ものが ${moving}こ ある`);
  } finally {
    await page.emulateMedia({ reducedMotion: null });
  }
  await reset();
  await enterSample();
  await go('together-friends');
  await visible(btn('ともだち番号を 作る'), 'ともだちは はじめから');
  await go('together-community');
  await visible(btn('会を さがす'), '会にも 入っていない');
});

// ---- まとめ ----
await test('27 画面のエラー・警告が出ていない', async () => {
  const filtered = problems.filter((p) => !/favicon\.ico|fonts\.(googleapis|gstatic)/i.test(p));
  assert(filtered.length === 0, filtered.slice(0, 3).join(' / '));
});

await browser.close();
const ng = results.filter((r) => !r.ok);
console.log(`\n${results.length - ng.length}/${results.length} 件が通りました`);
if (ng.length) {
  console.log('通らなかったもの：');
  for (const r of ng) console.log(`  - ${r.name}: ${r.why}`);
  process.exit(1);
}

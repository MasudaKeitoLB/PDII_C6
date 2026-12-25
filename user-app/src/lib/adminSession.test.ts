// 管理者のログインの 置き場所の テスト（監査指摘 H-05）。ブラウザの かわりに にせの 保存場所と 通信を 置く

import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { serverConfig } from './serverConfig.ts';

const KEY = 'hoho.admin.session.v1';
const TOKEN = 'a'.repeat(64);
const ACCOUNT = { id: 'temari-tamura01', name: '田村 美咲', role: 'staff', organization: 'てまり', facilityId: 'temari-01' };

class FakeStorage {
  readonly map = new Map<string, string>();
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.map.set(key, value);
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
}

const saved = { ...serverConfig };
const g = globalThis as unknown as { window?: unknown; fetch: unknown };
const realFetch = g.fetch;
let local: FakeStorage;
let session: FakeStorage;
let replies: Record<string, unknown>;
let pages = 0;
/** ほかのタブからの 知らせ（storage）は このテストでは 使わない */
const addEventListener = () => {};

/** ページを 開きなおす（モジュールの 中の おぼえを 新しくする） */
const openPage = async (): Promise<typeof import('./adminServer.ts')> => import(`./adminServer.ts?page=${(pages += 1)}`);

beforeEach(() => {
  local = new FakeStorage();
  session = new FakeStorage();
  replies = { hoho_admin_login: { status: 'ok', token: TOKEN, account: ACCOUNT }, hoho_admin_logout: { status: 'ok' } };
  g.window = { addEventListener, localStorage: local, sessionStorage: session };
  Object.assign(serverConfig, { status: 'on', url: 'https://hoho-test.invalid', headers: {} });
  g.fetch = async (url: string) => new Response(JSON.stringify(replies[url.split('/').pop() ?? ''] ?? { status: 'invalid' }));
});
after(() => {
  Object.assign(serverConfig, saved);
  g.fetch = realFetch;
  delete g.window;
});

test('ログインは sessionStorage だけに 残り、同じタブの 読みこみなおしでは 続く', async () => {
  const page = await openPage();
  assert.equal((await page.loginAdminOnServer(ACCOUNT.id, 'long-enough-pass')).status, 'ok');
  assert.ok(session.getItem(KEY)?.includes(TOKEN));
  assert.equal(local.map.size, 0);
  assert.deepEqual((await openPage()).getServerAdmin(), ACCOUNT);
  // タブを 閉じて 開きなおすと、もう一度 ログインが いる
  g.window = { addEventListener, localStorage: local, sessionStorage: new FakeStorage() };
  assert.equal((await openPage()).getServerAdmin(), null);
});

test('前の版が localStorage に 残した ログインは、開いたときに 消え、使われない', async () => {
  local.setItem(KEY, JSON.stringify({ token: TOKEN, account: ACCOUNT }));
  assert.equal((await openPage()).getServerAdmin(), null);
  assert.equal(local.getItem(KEY), null);
});

test('ログアウト・期限切れ（invalid_token）で どちらの 置き場所からも 消える', async () => {
  const page = await openPage();
  await page.loginAdminOnServer(ACCOUNT.id, 'long-enough-pass');
  local.setItem(KEY, 'べつのタブの 前の版');
  await page.logoutAdminOnServer();
  assert.equal(page.getServerAdmin(), null);
  assert.equal(session.getItem(KEY), null);
  assert.equal(local.getItem(KEY), null);

  await page.loginAdminOnServer(ACCOUNT.id, 'long-enough-pass');
  replies.hoho_admin_list_users = { status: 'invalid_token' };
  assert.deepEqual(await page.fetchAdminUsers(), { status: 'invalid_token' });
  assert.equal(page.getServerAdmin(), null);
  assert.equal(session.getItem(KEY), null);
});

test('保存が 使えない ブラウザでも、開いている間は 使える。こわれた値は ログインしていない あつかい', async () => {
  g.window = {
    addEventListener,
    get localStorage(): never {
      throw new Error('使えません');
    },
    get sessionStorage(): never {
      throw new Error('使えません');
    },
  };
  const page = await openPage();
  assert.equal(page.getServerAdmin(), null);
  assert.equal((await page.loginAdminOnServer(ACCOUNT.id, 'long-enough-pass')).status, 'ok');
  assert.deepEqual(page.getServerAdmin(), ACCOUNT);

  g.window = { addEventListener, localStorage: local, sessionStorage: session };
  for (const broken of ['{', '"x"', '{"token":"short","account":{}}', JSON.stringify({ token: TOKEN })]) {
    session.setItem(KEY, broken);
    assert.equal((await openPage()).getServerAdmin(), null, broken);
  }
});

test('担当の一覧・担当などの 変更：形の おかしい 担当は のぞき、断られた わけを 返す（H-01）', async () => {
  const page = await openPage();
  const meta = { careManagerId: null, careLevel: '要支援2', kana: 'やまだ はなこ' };
  assert.deepEqual(await page.fetchCareManagers(), { status: 'invalid_token' });
  assert.deepEqual(await page.updateAdminUserMeta('u1', meta), { status: 'invalid_token' });

  await page.loginAdminOnServer(ACCOUNT.id, 'long-enough-pass');
  const sent: Record<string, unknown>[] = [];
  const reply = g.fetch as (url: string) => Promise<Response>;
  g.fetch = async (url: string, init: { body: string }) => {
    sent.push(JSON.parse(init.body));
    return reply(url);
  };
  replies.hoho_admin_list_care_managers = { status: 'ok', careManagers: [{ id: 'cm-1', name: '佐藤 恵子', organization: 'x' }, { id: 'cm-2' }, null] };
  assert.deepEqual(await page.fetchCareManagers(), { status: 'ok', careManagers: [{ id: 'cm-1', name: '佐藤 恵子' }] });
  replies.hoho_admin_update_user_meta = { status: 'ok' };
  assert.deepEqual(await page.updateAdminUserMeta('u1', meta), { status: 'ok' });
  assert.deepEqual(sent.at(-1), { p_token: TOKEN, p_user_id: 'u1', p_care_manager_id: null, p_care_level: '要支援2', p_kana: 'やまだ はなこ' });
  for (const [status, expected] of [['forbidden', 'forbidden'], ['invalid', 'invalid'], ['なにか', 'offline'], ['invalid_token', 'invalid_token']]) {
    replies.hoho_admin_update_user_meta = { status };
    assert.equal((await page.updateAdminUserMeta('u1', meta)).status, expected);
  }
  assert.equal(page.getServerAdmin(), null);
});

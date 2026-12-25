// 管理者の 操作の記録・パスワードの長さ・ログインの期限の テスト（監査指摘 H-05）

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { MIGRATIONS, migrationSql, openDb } from './harness.mjs';

const PASSWORD = 'long-enough-pass';
const IP = '198.51.100.10';
const call = { headers: { 'cf-connecting-ip': IP } };
const agreed = { agreed: true, changedAt: '2026-12-01T00:00:00Z' };
const SHARES = { p_shares: { facility: agreed, careManager: agreed } };

let s;
const account = (id, role, password = PASSWORD) =>
  s.db.query('select hoho.upsert_admin_account($1, $2, $3, $4, $5, $6)', [id, password, `${id}の名前`, role, '所属', 'temari']);
const login = (id, password = PASSWORD) => s.rpc('hoho_admin_login', { p_id: id, p_password: password }, call);
const logs = () => s.rows('select admin_id, action, target_user_id, ip_hash, metadata from hoho.admin_audit_logs order by id');
/** fn の 間に 増えた 記録だけを 返す */
const newLogs = async (fn) => {
  const n = (await logs()).length;
  await fn();
  return (await logs()).slice(n);
};

before(async () => {
  s = await openDb();
  await account('staff-a', 'staff');
  await account('cm-sato', 'careManager');
  await account('cm-kimura', 'careManager');
});
after(() => s.close());

test('ログイン・一覧・詳しく見る・目標の変更・担当の変更・ログアウトが 1行ずつ 残る（変える前と あとも）', async () => {
  const u = await s.register({ careManagerId: 'cm-sato', dailyGoalSteps: 5000 }, SHARES);
  let token;
  const rows = await newLogs(async () => {
    ({ token } = await login('staff-a'));
    assert.equal((await s.rpc('hoho_admin_list_users', { p_token: token }, call)).users.length, 1);
    await s.rpc('hoho_admin_get_user', { p_token: token, p_user_id: u.id }, call);
    await s.rpc('hoho_admin_set_goal', { p_token: token, p_user_id: u.id, p_goal: 5500 }, call);
    await s.rpc('hoho_admin_update_user_meta', { p_token: token, p_user_id: u.id, p_care_manager_id: 'cm-kimura', p_care_level: '要支援1', p_kana: 'やまだ' }, call);
    await s.rpc('hoho_admin_logout', { p_token: token }, call);
    // もう切れている・でたらめな 合言葉の ログアウトは 残さない
    await s.rpc('hoho_admin_logout', { p_token: token }, call);
    await s.rpc('hoho_admin_logout', { p_token: 'a'.repeat(64) }, call);
  });
  assert.deepEqual(
    rows.map((r) => [r.action, r.target_user_id, r.metadata]),
    [
      ['login_ok', null, {}],
      ['list_users', null, { count: 1 }],
      ['get_user', u.id, {}],
      ['set_goal', u.id, { oldGoal: 5000, newGoal: 5500 }],
      [
        'update_user_meta',
        u.id,
        { old: { careManagerId: 'cm-sato', careLevel: null, kana: null }, new: { careManagerId: 'cm-kimura', careLevel: '要支援1', kana: 'やまだ' } },
      ],
      ['logout', null, {}],
    ],
  );
  for (const r of rows) {
    assert.equal(r.admin_id, 'staff-a');
    assert.match(r.ip_hash, /^[0-9a-f]{64}$/);
  }
});

test('見られない人を 見よう・変えようとしたことも 残る', async () => {
  const u = await s.register({ name: '見せない人' });
  const { token } = await login('cm-sato');
  const rows = await newLogs(async () => {
    await s.rpc('hoho_admin_get_user', { p_token: token, p_user_id: u.id }, call);
    await s.rpc('hoho_admin_set_goal', { p_token: token, p_user_id: u.id, p_goal: 3000 }, call);
    await s.rpc('hoho_admin_update_user_meta', { p_token: token, p_user_id: u.id, p_care_manager_id: null, p_care_level: null, p_kana: null }, call);
    await s.rpc('hoho_admin_get_user', { p_token: 'b'.repeat(64), p_user_id: u.id }, call);
  });
  assert.deepEqual(rows.map((r) => [r.admin_id, r.action, r.target_user_id]), [
    ['cm-sato', 'get_user_forbidden', u.id],
    ['cm-sato', 'set_goal_forbidden', u.id],
    ['cm-sato', 'update_user_meta_forbidden', u.id],
  ]);
});

test('ログインの失敗と 待ちが 残る。待ちは つづけて押しても 1分に 1行。いないIDは 打った文字を 残さない', async () => {
  const rows = await newLogs(async () => {
    for (let i = 0; i < 5; i += 1) await login('staff-a', `himitsu-no-pass-${i}`);
    for (let i = 0; i < 4; i += 1) assert.equal((await login('staff-a')).status, 'wait');
    await login('machigaete-utta-password', 'x');
  });
  assert.deepEqual(rows.map((r) => [r.admin_id, r.action]), [...Array(5).fill(['staff-a', 'login_fail']), ['staff-a', 'login_wait'], [null, 'login_fail']]);
  assert.deepEqual(rows.at(-1).metadata, { knownId: false });
  await s.db.exec('delete from hoho.login_attempts');
});

test('パスワード・合言葉・生の IPアドレスは 記録の どこにも ない', async () => {
  const { token } = await login('staff-a');
  await s.rpc('hoho_admin_list_users', { p_token: token }, call);
  const text = JSON.stringify(await s.rows('select * from hoho.admin_audit_logs'));
  for (const secret of [PASSWORD, 'himitsu-no-pass', 'machigaete-utta-password', token, IP]) assert.ok(!text.includes(secret), secret);
});

test('記録は だれにも 書きかえられず、消せない。利用者や アカウントを 消しても 残る', async () => {
  const before = await logs();
  assert.ok(before.length > 0);
  for (const sql of ["update hoho.admin_audit_logs set action = 'x'", 'delete from hoho.admin_audit_logs', 'truncate hoho.admin_audit_logs', 'delete from hoho.admin_audit_logs where false'])
    await assert.rejects(s.db.exec(sql), /append-only/, sql);
  for (const role of ['anon', 'authenticated', 'service_role']) {
    await s.db.exec(`set role ${role}`);
    for (const sql of ['select * from hoho.admin_audit_logs', 'delete from hoho.admin_audit_logs', "insert into hoho.admin_audit_logs (action) values ('x')", "select hoho.write_admin_audit('x', 'y')"])
      await assert.rejects(s.db.query(sql), /permission denied/, `${role}: ${sql}`);
    await s.db.exec('reset role');
  }
  await s.db.exec("delete from hoho.app_users; delete from hoho.admin_accounts where id = 'cm-kimura'");
  assert.deepEqual(await logs(), before);
  await account('cm-kimura', 'careManager');
});

test('監査の記録を 読む 関数は ブラウザに 出していない', async () => {
  assert.deepEqual((await s.anonFunctions()).filter((f) => /audit|log(s|_)/.test(f.replace(/hoho_admin_log(in|out)|hoho_login_user/, ''))), []);
});

test('パスワードは 発行・変更の ときだけ 12文字から（空白だけ・前後の空白で のばすのは だめ）', async () => {
  for (const bad of [null, '', '1234', 'a'.repeat(11), ' '.repeat(20), `  ${'a'.repeat(11)}  `]) await assert.rejects(account('new-staff', 'staff', bad), /at least 12/);
  assert.equal((await s.rows("select 1 from hoho.admin_accounts where id = 'new-staff'")).length, 0);
  await account('new-staff', 'staff', 'a'.repeat(12));
  assert.equal((await login('new-staff', 'a'.repeat(12))).status, 'ok');
  await assert.rejects(account('new-staff', 'staff', 'short'), /at least 12/);
  assert.equal((await login('new-staff', 'a'.repeat(12))).status, 'ok', '断られた変更で 前のパスワードが 変わらない');
});

test('ログインは 8時間 使わないか、24時間 たつと 切れる。使っていれば 24時間までは 切れない', async () => {
  const { token } = await login('staff-a');
  const me = async () => (await s.rpc('hoho_admin_me', { p_token: token })).status;
  const age = (created, used) =>
    s.db.query(
      "update hoho.admin_sessions set created_at = now() - $1::interval, last_used_at = now() - $2::interval, expires_at = least(now() - $1::interval + interval '24 hours', now() - $2::interval + interval '8 hours') where token_hash = hoho.sha256_hex($3)",
      [created, used, token],
    );
  const left = async () => Number((await s.one('select extract(epoch from expires_at - now()) / 3600 as h from hoho.admin_sessions where token_hash = hoho.sha256_hex($1)', [token])).h);
  assert.ok(Math.abs((await left()) - 8) < 0.1);
  await age('7 hours 59 minutes', '7 hours 59 minutes');
  assert.equal(await me(), 'ok');
  assert.ok(Math.abs((await left()) - 8) < 0.1, '使うと 8時間に もどる');
  await age('20 hours', '1 hour');
  assert.equal(await me(), 'ok');
  assert.ok(Math.abs((await left()) - 4) < 0.1, '入ってから 24時間より 先には のびない');
  await age('24 hours 1 minute', '1 minute');
  assert.equal(await me(), 'invalid_token');
  await age('9 hours', '8 hours 1 minute');
  assert.equal(await me(), 'invalid_token');
  assert.equal((await s.rpc('hoho_admin_list_users', { p_token: token })).status, 'invalid_token');
});

test('前の版からの 移りかわり：短いパスワードの人も 入れ、前からの 長い期限は ちぢみ、のびることは ない', async () => {
  const old = await openDb({ upTo: '20261225120000_hoho_ip_scoped_lockout.sql' });
  await old.db.exec("select hoho.upsert_admin_account('old-staff', '1234', '前からの人', 'staff', '所属', 'temari')");
  const enter = async () => (await old.rpc('hoho_admin_login', { p_id: 'old-staff', p_password: '1234' })).token;
  const me = async (token) => (await old.rpc('hoho_admin_me', { p_token: token })).status;
  const [fresh, idle, ancient] = [await enter(), await enter(), await enter()];
  const set = (token, created, used) =>
    old.db.query("update hoho.admin_sessions set created_at = now() - $1::interval, last_used_at = now() - $2::interval, expires_at = now() + interval '7 days' where token_hash = hoho.sha256_hex($3)", [created, used, token]);
  await set(fresh, '1 hour', '1 minute');
  await set(idle, '10 hours', '9 hours');
  await set(ancient, '30 days', '1 minute');
  for (const file of MIGRATIONS.filter((f) => f > '20261225120000_hoho_ip_scoped_lockout.sql')) await old.db.exec(migrationSql(file));
  assert.equal(await me(fresh), 'ok');
  assert.equal(await me(idle), 'invalid_token');
  assert.equal(await me(ancient), 'invalid_token');
  assert.equal((await old.rpc('hoho_admin_login', { p_id: 'old-staff', p_password: '1234' })).status, 'ok');
  assert.equal((await old.rpc('hoho_admin_login', { p_id: 'old-staff', p_password: '12345' })).status, 'no');
  await old.close();
});

test('マイグレーションを はじめから ぜんぶ もう一度 流しても、記録・アカウントは 残り、同じように 動く', async () => {
  const u = await s.register({ name: '二度目 花子' }, SHARES);
  const before = await logs();
  for (const file of MIGRATIONS) await s.db.exec(migrationSql(file));
  assert.deepEqual(await logs(), before);
  const { token } = await login('staff-a');
  const rows = await newLogs(async () => {
    assert.equal((await s.rpc('hoho_admin_get_user', { p_token: token, p_user_id: u.id }, call)).status, 'ok');
    assert.equal((await s.rpc('hoho_admin_get_user', { p_token: token, p_user_id: randomUUID() }, call)).status, 'forbidden');
  });
  assert.deepEqual(rows.map((r) => r.action), ['get_user', 'get_user_forbidden']);
  await assert.rejects(account('new-2', 'staff', '1234'), /at least 12/);
  await assert.rejects(s.db.exec('delete from hoho.admin_audit_logs'), /append-only/);
});

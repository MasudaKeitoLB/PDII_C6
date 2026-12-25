// 歩く力の 記録の テスト（20261226120000_hoho_walktest.sql。npm run test:sql）

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { WALK_TEST_KINDS } from '../../src/lib/walktest.ts';
import { migrationSql, openDb } from './harness.mjs';

const PW = 'mihon-no-aikotoba-1';
const tokens = {};
let s;

before(async () => {
  s = await openDb();
  await s.db.query('select hoho.upsert_operator_account($1, $2, $3)', ['op', PW, '見本 運営者']);
  for (const [id, role, facility] of [
    ['staff', 'staff', 'temari'],
    ['staff2', 'staff', 'temari'],
    ['far', 'staff', 'hoka-no-shisetsu'],
    ['cm', 'careManager', 'temari'],
  ]) {
    await s.db.query('select hoho.upsert_admin_account($1, $2, $3, $4, $5, $6)', [id, PW, `見本 ${id}`, role, '見本の 施設', facility]);
  }
  for (const id of ['op', 'staff', 'staff2', 'far', 'cm']) tokens[id] = (await s.rpc('hoho_admin_login', { p_id: id, p_password: PW })).token;
});
after(() => s.close());

const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const tomorrow = new Date(Date.now() + 33 * 3600_000).toISOString().slice(0, 10);
const agree = (agreed = true) => ({ agreed, changedAt: new Date().toISOString() });
/** 施設にも ケアマネージャーにも 見せると 同意した人 */
const person = (shares = { facility: agree(), careManager: agree() }) => s.register({ careManagerId: 'cm' }, { p_shares: shares });
const setShare = (user, agreed) => s.db.query(`update hoho.share_consents set agreed = $2 where user_id = $1 and target = 'facility'`, [user.id, agreed]);

const list = (user, as = 'staff') => s.rpc('hoho_walktest_staff_list', { p_token: tokens[as], p_user_id: user.id });
const mine = (user) => s.rpc('hoho_walktest_mine', { p_token: user.token });
const save = (user, over = {}, as = 'staff') =>
  s.rpc('hoho_walktest_staff_save', {
    p_token: tokens[as],
    p_user_id: user.id,
    p_id: over.id ?? randomUUID(),
    p_rev: over.rev ?? 0,
    p_tested_on: 'day' in over ? over.day : today,
    p_results: over.results ?? { 'walk-5m': 6.2, 'one-leg': 12 },
    p_note: 'note' in over ? over.note : 'つえを 使って 歩きました',
  });
const remove = (user, id, rev, as = 'staff') => s.rpc('hoho_walktest_staff_remove', { p_token: tokens[as], p_user_id: user.id, p_id: id, p_rev: rev });

test('入れた 記録を 本人と 施設の スタッフが 見られる。もう一度 SQL を 流しても のこる', async () => {
  const user = await person();
  const saved = await save(user);
  assert.equal(saved.status, 'ok');
  await s.db.exec(migrationSql('20261226120000_hoho_walktest.sql'));
  assert.deepEqual(await mine(user), {
    status: 'ok',
    tests: [{ id: saved.test.id, testedOn: today, results: { 'walk-5m': 6.2, 'one-leg': 12 }, note: 'つえを 使って 歩きました' }],
  });
  assert.deepEqual((await list(user)).tests, [saved.test]);
  assert.equal(saved.test.by, '見本 staff');
});

test('入れる・見る・直す・取り消すが できるのは、同じ 施設の スタッフだけ', async () => {
  const user = await person();
  const { test: t } = await save(user);
  for (const as of ['far', 'cm', 'op']) {
    assert.deepEqual(await list(user, as), { status: 'forbidden' }, as);
    assert.deepEqual(await save(user, {}, as), { status: 'forbidden' }, as);
    assert.deepEqual(await save(user, { id: t.id, rev: 1 }, as), { status: 'forbidden' }, as);
    assert.deepEqual(await remove(user, t.id, 1, as), { status: 'forbidden' }, as);
  }
  const noOne = { id: randomUUID() };
  assert.deepEqual(await list(noOne), { status: 'forbidden' });
  assert.equal((await s.rpc('hoho_walktest_staff_list', { p_token: user.token, p_user_id: user.id })).status, 'invalid_token');
  assert.equal((await s.rpc('hoho_walktest_mine', { p_token: tokens.staff })).status, 'invalid_token');
  assert.equal((await mine(user)).tests.length, 1);
});

test('見せるのを やめたら スタッフからは すぐ 見えなくなり、入れることも できない。本人には 見えたまま', async () => {
  const user = await person();
  const { test: t } = await save(user);
  await setShare(user, false);
  assert.deepEqual(await list(user), { status: 'forbidden' });
  assert.deepEqual(await save(user), { status: 'forbidden' });
  assert.deepEqual(await save(user, { id: t.id, rev: 1 }), { status: 'forbidden' });
  assert.deepEqual(await remove(user, t.id, 1), { status: 'forbidden' });
  assert.equal((await mine(user)).tests.length, 1);
  await setShare(user, true);
  assert.equal((await list(user)).tests.length, 1);
  // はじめから 同意していない人
  assert.deepEqual(await save(await person({ facility: agree(false), careManager: agree() })), { status: 'forbidden' });
});

test('ほかの人の 記録は 見えない。記録の id が わかっても ほかの人の 記録として 直せない', async () => {
  const [a, b] = [await person(), await person()];
  const { test: t } = await save(a);
  assert.deepEqual((await mine(b)).tests, []);
  assert.equal((await save(b, { id: t.id, rev: 1, note: '別の人' })).status, 'changed');
  assert.equal((await save(b, { id: t.id })).status, 'changed');
  assert.equal((await remove(b, t.id, 1)).status, 'changed');
  assert.equal((await mine(a)).tests[0].note, 'つえを 使って 歩きました');
});

test('直す：先に 直した人が いたら 上書きしない。送りなおしても 1件の まま', async () => {
  const user = await person();
  const id = randomUUID();
  assert.equal((await save(user, { id })).status, 'ok');
  assert.equal((await save(user, { id })).test.rev, 1);
  const fix = { id, rev: 1, results: { 'walk-5m': 6.8 }, note: '' };
  const fixed = await save(user, fix, 'staff2');
  assert.deepEqual([fixed.test.rev, fixed.test.results, fixed.test.by], [2, { 'walk-5m': 6.8 }, '見本 staff2']);
  assert.equal((await save(user, fix, 'staff2')).test.rev, 2);
  assert.equal((await save(user, { id, rev: 1, note: 'あとから' })).status, 'changed');
  assert.equal((await mine(user)).tests.length, 1);
});

test('取り消す：本人からも スタッフからも 見えなくなる。行は のこる。取り消した ものは 直せない', async () => {
  const user = await person();
  const { test: t } = await save(user);
  assert.equal((await remove(user, t.id, 9)).status, 'changed');
  assert.equal((await remove(user, t.id, 1)).status, 'ok');
  assert.equal((await remove(user, t.id, 1)).status, 'ok');
  assert.deepEqual([(await mine(user)).tests, (await list(user)).tests], [[], []]);
  assert.equal((await save(user, { id: t.id, rev: 2 })).status, 'changed');
  assert.ok((await s.one('select removed_at from hoho.walk_tests where id = $1', [t.id])).removed_at);
});

test('入力の 上限', async () => {
  const user = await person();
  const bad = [
    { results: {} },
    { results: [] },
    { results: { 'walk-5m': 0 } },
    { results: { 'walk-5m': -1 } },
    { results: { 'walk-5m': 300.1 } },
    { results: { 'walk-5m': 6.25 } },
    { results: { 'walk-5m': '6.2' } },
    { results: { 'walk-5m': null } },
    { results: { 'walk-10m': 6.2 } },
    { day: tomorrow },
    { day: '2026-02-30' },
    { day: 'きょう' },
    { day: null },
    { note: 'あ'.repeat(61) },
    { note: '2行\n目' },
    { id: null },
    { rev: null },
  ];
  for (const over of bad) {
    const reply = await s.rpc('hoho_walktest_staff_save', {
      p_token: tokens.staff,
      p_user_id: user.id,
      p_id: 'id' in over ? over.id : randomUUID(),
      p_rev: 'rev' in over ? over.rev : 0,
      p_tested_on: 'day' in over ? over.day : today,
      p_results: over.results ?? { 'walk-5m': 6.2 },
      p_note: over.note ?? '',
    });
    assert.equal(reply.status, 'invalid', JSON.stringify(over));
  }
  assert.deepEqual((await mine(user)).tests, []);
  assert.equal((await save(user, { results: { 'up-and-go': 300 }, note: null })).status, 'ok');
});

test('種類は 表に 1行 足せば ふやせる。画面側の 表と そろっている', async () => {
  assert.deepEqual(
    await s.rows('select id, max_seconds as max from hoho.walk_test_kinds order by id'),
    WALK_TEST_KINDS.map((k) => ({ id: k.id, max: k.maxSeconds })).sort((a, b) => (a.id < b.id ? -1 : 1)),
  );
  const user = await person();
  await s.db.exec(`insert into hoho.walk_test_kinds (id, max_seconds) values ('mihon', 60)`);
  assert.equal((await save(user, { results: { mihon: 30 } })).status, 'ok');
  await s.db.exec(`delete from hoho.walk_test_kinds where id = 'mihon'`);
});

test('監査ログの 関数が あれば、見た・入れた・直した・取り消したを 残す（秒数や 一言は 残さない）', async () => {
  await s.db.exec(`
    create table hoho.test_log (admin_id text, action text, target uuid, meta jsonb);
    create function hoho.write_admin_audit(p_admin_id text, p_action text, p_target_user_id uuid default null, p_metadata jsonb default '{}'::jsonb)
    returns void language sql set search_path = '' as $f$ insert into hoho.test_log values (p_admin_id, p_action, p_target_user_id, p_metadata) $f$;`);
  const user = await person();
  const { test: t } = await save(user);
  await save(user, { id: t.id, rev: 1, results: { 'walk-5m': 77.7 }, note: '一言' });
  await list(user);
  await remove(user, t.id, 2);
  const log = await s.rows('select * from hoho.test_log');
  assert.deepEqual(log.map((l) => l.action), ['walktest_add', 'walktest_fix', 'walktest_view', 'walktest_remove']);
  assert.ok(log.every((l) => l.admin_id === 'staff' && l.target === user.id));
  assert.doesNotMatch(JSON.stringify(log), /77\.7|一言/);
});

test('利用者を 消すと 歩く力の 記録も 消える', async () => {
  const user = await person();
  await save(user);
  await s.db.query('delete from hoho.app_users where id = $1', [user.id]);
  assert.equal((await s.one('select count(*)::int as n from hoho.walk_tests where user_id = $1', [user.id])).n, 0);
});

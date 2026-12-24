// 施設・担当ケアマネージャーの 名前と、施設のスタッフによる 変更の テスト（監査指摘 H-01）

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { openDb } from './harness.mjs';

const PASSWORD = 'long-enough-pass';
let s;
const tokens = {};

const account = (id, name, role, facility, active = true) =>
  s.db.query('select hoho.upsert_admin_account($1, $2, $3, $4, $5, $6, $7)', [id, PASSWORD, name, role, '所属', facility, active]);
const login = async (id) => (await s.rpc('hoho_admin_login', { p_id: id, p_password: PASSWORD })).token;
const pull = async (token) => (await s.rpc('hoho_pull_user', { p_token: token })).user;
const shares = (agreed) => {
  const v = { agreed, changedAt: '2026-12-01T00:00:00Z' };
  return { p_shares: { facility: v, careManager: v } };
};
const update = (token, userId, over = {}) =>
  s.rpc('hoho_admin_update_user_meta', { p_token: token, p_user_id: userId, p_care_manager_id: null, p_care_level: null, p_kana: null, ...over });

before(async () => {
  s = await openDb();
  await account('staff-a', '田村 美咲', 'staff', 'temari-01');
  await account('staff-b', '別の人', 'staff', 'other-99');
  await account('cm-sato', '佐藤 恵子', 'careManager', 'temari-01');
  await account('cm-kimura', '木村 和也', 'careManager', 'temari-01');
  await account('cm-stopped', 'やめた人', 'careManager', 'temari-01', false);
  await account('cm-other', 'ほかの施設の人', 'careManager', 'other-99');
  for (const id of ['staff-a', 'staff-b', 'cm-sato', 'cm-kimura']) tokens[id] = await login(id);
});
after(() => s.close());

test('取りこむ中身に 施設と 担当の 本当の名前・変更日時が 入り、前からの項目も そろっている', async () => {
  const u = await s.register({ facilityId: 'temari-01', careManagerId: 'cm-kimura' }, shares(true));
  const p = await pull(u.token);
  assert.equal(p.facilityName, 'てまりフィットネス');
  assert.equal(p.careManagerName, '木村 和也');
  assert.ok(p.profileChangedAt);
  assert.equal(p.goalChangedAt, null);
  const keys = ['careManagerId', 'days', 'facilityId', 'game', 'lastReceivedAt', 'profile', 'registeredAt', 'shares', 'userId'];
  for (const k of keys) assert.ok(k in p, `${k} が ない`);
  assert.deepEqual(Object.keys(p.profile).sort(), ['birthday', 'dailyGoalSteps', 'gender', 'heightCm', 'letter', 'name', 'nickname', 'textSize', 'weightKg']);
});

test('担当が いない人・知らない施設の人・担当の欄が スタッフの人は、名前を 作らずに null を 返す', async () => {
  const none = await pull((await s.register({ facilityId: 'unknown-1', careManagerId: null })).token);
  assert.equal(none.facilityName, null);
  assert.equal(none.careManagerId, null);
  assert.equal(none.careManagerName, null);
  assert.equal((await pull((await s.register({ careManagerId: 'staff-a' })).token)).careManagerName, null);
});

test('担当に えらべるのは 同じ施設の いま使える ケアマネージャーだけ。ケアマネージャーは 一覧を 見られない', async () => {
  const r = await s.rpc('hoho_admin_list_care_managers', { p_token: tokens['staff-a'] });
  assert.equal(r.status, 'ok');
  assert.deepEqual(r.careManagers.map((c) => c.id).sort(), ['cm-kimura', 'cm-sato']);
  assert.deepEqual(Object.keys(r.careManagers[0]).sort(), ['id', 'name', 'organization']);
  assert.equal((await s.rpc('hoho_admin_list_care_managers', { p_token: tokens['cm-sato'] })).status, 'forbidden');
  assert.equal((await s.rpc('hoho_admin_list_care_managers', { p_token: 'f'.repeat(64) })).status, 'invalid_token');
});

test('施設のスタッフが 変えた 担当・介護レベル・よみがなが 残り、本人の端末にも 新しい担当の名前が 届く', async () => {
  const u = await s.register({ facilityId: 'temari-01' }, shares(true));
  const before = await s.one('select profile_changed_at from hoho.app_users where id = $1', [u.id]);
  const r = await update(tokens['staff-a'], u.id, { p_care_manager_id: 'cm-kimura', p_care_level: '要支援1', p_kana: ' やまだ はなこ ' });
  assert.deepEqual(r, { status: 'ok', careManagerId: 'cm-kimura', careManagerName: '木村 和也', careLevel: '要支援1', kana: 'やまだ はなこ' });
  const p = await pull(u.token);
  assert.equal(p.careManagerName, '木村 和也');
  assert.deepEqual(await s.one('select profile_changed_at from hoho.app_users where id = $1', [u.id]), before, 'プロフィールの 変更日時は 進めない');
  // 担当に なった人には 見え、前の人・ほかの人には 見えない
  const ids = async (t) => (await s.rpc('hoho_admin_list_users', { p_token: t })).users.map((x) => x.id);
  assert.ok((await ids(tokens['cm-kimura'])).includes(u.id));
  assert.ok(!(await ids(tokens['cm-sato'])).includes(u.id));
  // 空にすると「なし」に もどる
  assert.deepEqual(await update(tokens['staff-a'], u.id, { p_care_level: '  ' }), { status: 'ok', careManagerId: null, careManagerName: null, careLevel: null, kana: null });
});

test('変えられないとき：ケアマネージャー・ほかの施設・共有して いない人・いない人・合言葉ちがいは 断り、何も 変わらない', async () => {
  const u = await s.register({ facilityId: 'temari-01', careManagerId: 'cm-sato' }, shares(true));
  const closed = await s.register({ facilityId: 'temari-01' }, shares(false));
  const change = { p_care_manager_id: 'cm-kimura', p_care_level: '要介護5', p_kana: 'かわった' };
  assert.equal((await update(tokens['cm-sato'], u.id, change)).status, 'forbidden');
  assert.equal((await update(tokens['staff-b'], u.id, change)).status, 'forbidden');
  assert.equal((await update(tokens['staff-a'], closed.id, change)).status, 'forbidden');
  assert.equal((await update(tokens['staff-a'], randomUUID(), change)).status, 'forbidden');
  assert.equal((await update('0'.repeat(64), u.id, change)).status, 'invalid_token');
  for (const bad of [{ p_care_manager_id: 'cm-other' }, { p_care_manager_id: 'cm-stopped' }, { p_care_manager_id: 'staff-a' }, { p_care_manager_id: 'いない' }, { p_care_level: 'あ'.repeat(21) }, { p_kana: 'あ'.repeat(41) }])
    assert.equal((await update(tokens['staff-a'], u.id, { p_care_manager_id: 'cm-sato', ...bad })).status, 'invalid', JSON.stringify(bad));
  assert.deepEqual(await s.one('select care_manager_id, care_level, kana from hoho.app_users where id = $1', [u.id]), { care_manager_id: 'cm-sato', care_level: null, kana: null });
});

test('担当の人が やめたあとでも、担当を そのままにして 介護レベルを 直せる', async () => {
  const u = await s.register({ facilityId: 'temari-01', careManagerId: 'cm-stopped' }, shares(true));
  const r = await update(tokens['staff-a'], u.id, { p_care_manager_id: 'cm-stopped', p_care_level: '要介護2' });
  assert.equal(r.status, 'ok');
  assert.equal(r.careLevel, '要介護2');
});

test('ブラウザ（anon）から 施設の表は 読めず、中の関数も よべない', async () => {
  const functions = await s.anonFunctions();
  assert.ok(functions.includes('public.hoho_admin_update_user_meta'));
  assert.ok(functions.includes('public.hoho_admin_list_care_managers'));
  await s.db.exec('set role anon');
  await assert.rejects(s.db.query('select * from hoho.facilities'), /permission denied/);
  await assert.rejects(s.db.query('select hoho.user_payload(null, null)'), /permission denied/);
  await assert.rejects(s.db.query('select hoho.user_day_goals(null)'), /permission denied/);
  await s.db.exec('reset role');
});

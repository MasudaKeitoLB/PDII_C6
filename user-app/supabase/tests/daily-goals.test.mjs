// 日ごとの目標と「今日」の日付の テスト（監査指摘 M-09）

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { MIGRATIONS, migrationSql, openDb } from './harness.mjs';

const PASSWORD = 'long-enough-pass';
const DAY = 86_400_000;
const agreed = { agreed: true, changedAt: '2026-01-01T00:00:00Z' };
/** n日前の、いまと同じ時刻 */
const ago = (n) => new Date(Date.now() - n * DAY).toISOString();
/** その日時の 日本の日付 */
const key = (iso) => new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(0, 10);
const back = (n) => key(ago(n));

let s;
let staff;

const openWithStaff = async (options) => {
  const db = await openDb(options);
  await db.db.query("select hoho.upsert_admin_account('staff-a', $1, '田村', 'staff', 'てまり', 'temari')", [PASSWORD]);
  return { db, staff: (await db.rpc('hoho_admin_login', { p_id: 'staff-a', p_password: PASSWORD })).token };
};
/** registeredDaysAgo 日前に 登録した人 */
const person = (over, registeredDaysAgo = 20, db = s) =>
  db.register(over, { p_shares: { facility: agreed, careManager: agreed }, p_registered_at: ago(registeredDaysAgo) });
const push = (u, ...changes) => s.rpc('hoho_push_changes', { p_token: u.token, p_changes: changes });
const day = (n, steps) => ({ type: 'day', date: back(n), steps, at: ago(n) });
const goal = (n, steps) => ({ type: 'goal', dailyGoalSteps: steps, changedAt: ago(n) });
const detail = async (u, db = s, token = staff) => (await db.rpc('hoho_admin_get_user', { p_token: token, p_user_id: u.id })).user;
const pullGoals = async (u) => (await s.rpc('hoho_pull_user', { p_token: u.token })).user.dayGoals;

before(async () => {
  ({ db: s, staff } = await openWithStaff());
});
after(() => s.close());

test('管理者が 目標を 上げても、過ぎた日の 目標（達成）は そのまま。今日からは 新しい目標', async () => {
  const u = await person({ dailyGoalSteps: 3000 });
  await push(u, day(3, 3500), day(1, 3500), day(0, 3500));
  assert.equal((await s.rpc('hoho_admin_set_goal', { p_token: staff, p_user_id: u.id, p_goal: 5000 })).status, 'ok');
  const { dayGoals, dailyGoalSteps, days } = await detail(u);
  assert.equal(dailyGoalSteps, 5000);
  assert.equal(dayGoals[back(0)], 5000);
  for (let n = 1; n <= 34; n += 1) assert.equal(dayGoals[back(n)], 3000, `${n}日前`);
  assert.equal(Object.keys(dayGoals).length, 35);
  assert.ok(days[back(1)] >= dayGoals[back(1)], '達成が 消えた');
  // 本人の端末にも 同じものが 届く（記録のある日と 今日）
  assert.deepEqual(await pullGoals(u), { [back(3)]: 3000, [back(1)]: 3000, [back(0)]: 5000 });
});

test('本人が 変えて おくれて 届いた 目標は、変えた日から。同じ日に 何度 変えても その日の さいごの 目標', async () => {
  const u = await person({ dailyGoalSteps: 3000 });
  await push(u, goal(5, 4000), goal(2, 4500), { ...goal(2, 6000), changedAt: new Date(Date.parse(ago(2)) + 1).toISOString() });
  const { dayGoals } = await detail(u);
  assert.deepEqual([6, 5, 4, 3, 2, 1, 0].map((n) => dayGoals[back(n)]), [3000, 4000, 4000, 4000, 6000, 6000, 6000]);
  // 前の変更より 古い変更は 目標そのものが 変わらないので、残らない
  await push(u, goal(4, 9000));
  assert.deepEqual((await detail(u)).dayGoals, dayGoals);
});

test('前の版の 端末が プロフィールに 入れて 送る 目標も 残る。目標の ほかの 変更では 増えない', async () => {
  const u = await person({ dailyGoalSteps: 3000 });
  await push(u, { type: 'profile', changedAt: ago(1), profile: { nickname: 'はな', dailyGoalSteps: 3500 } });
  const count = async () => (await s.one('select count(*)::int as n from hoho.daily_goals where user_id = $1', [u.id])).n;
  assert.equal(await count(), 2);
  assert.equal((await detail(u)).dayGoals[back(1)], 3500);
  await push(u, { type: 'profile', changedAt: ago(0), profile: { nickname: 'はなこ' } }, day(0, 100));
  assert.equal(await count(), 2);
});

test('端末の時計が ずれていても、今日の目標は いつも いまの目標（先の日・登録より前の日には しない）', async () => {
  const future = await person({ dailyGoalSteps: 3000 });
  await push(future, { ...goal(0, 4000), changedAt: ago(-0.9) });
  const past = await person({ dailyGoalSteps: 3000 }, 0);
  await push(past, { ...goal(0, 4000), changedAt: '2001-01-01T00:00:00Z' });
  for (const u of [future, past]) {
    const { dayGoals, dailyGoalSteps } = await detail(u);
    assert.equal(dailyGoalSteps, 4000);
    assert.equal(dayGoals[back(0)], 4000);
    assert.equal((await s.rows('select 1 from hoho.daily_goals where user_id = $1 and day > $2', [u.id, back(0)])).length, 0);
  }
  assert.equal((await detail(future)).dayGoals[back(1)], 3000);
  // 登録した人の 時計が 先に 進んでいても こわれない
  const ahead = await person({ dailyGoalSteps: 2500 }, -0.9);
  assert.equal(ahead.reply.status, 'ok');
  assert.equal((await detail(ahead)).dayGoals[back(0)], 2500);
});

test('today は サーバーが 歩数を 切り出した 日本の日付。データベースの 時間帯の 設定に よらない', async () => {
  const u = await person({ name: '時間帯 太郎' });
  await push(u, day(0, 1234), day(7, 1000));
  for (const zone of ['UTC', 'Asia/Tokyo', 'America/Los_Angeles', 'Pacific/Kiritimati']) {
    await s.db.exec(`set time zone '${zone}'`);
    const list = await s.rpc('hoho_admin_list_users', { p_token: staff });
    const one = await s.rpc('hoho_admin_get_user', { p_token: staff, p_user_id: u.id });
    assert.equal(list.today, back(0), zone);
    assert.equal(one.today, back(0), zone);
    const row = list.users.find((x) => x.id === u.id);
    assert.equal(row.days[list.today], 1234, zone);
    assert.equal(row.todaySteps, 1234, zone);
    assert.equal(row.days[back(7)], 1000, zone);
    assert.equal(one.user.dayGoals[one.today], one.user.dailyGoalSteps, zone);
  }
  await s.db.exec("set time zone 'UTC'");
});

test('一覧には 日ごとの目標を 入れない。監査の記録・項目の しぼりこみは 前のまま', async () => {
  const u = await person({ name: '一覧 花子' });
  const list = await s.rpc('hoho_admin_list_users', { p_token: staff });
  const row = list.users.find((x) => x.id === u.id);
  assert.deepEqual(Object.keys(list).sort(), ['fetchedAt', 'status', 'today', 'users']);
  assert.deepEqual(Object.keys(row).sort(), [
    'age', 'careLevel', 'careManagerId', 'careManagerName', 'dailyGoalSteps', 'days', 'facilityId', 'id', 'kana', 'lastSyncAt', 'name', 'registeredAt', 'todayDistanceKm', 'todayKcal', 'todaySteps',
  ]);
  assert.deepEqual(Object.keys(await detail(u)).sort(), [...Object.keys(row), 'dailyMetrics', 'dayGoals'].sort());
  const last = await s.rows('select action, target_user_id from hoho.admin_audit_logs order by id desc limit 2');
  assert.deepEqual(last, [
    { action: 'get_user', target_user_id: u.id },
    { action: 'list_users', target_user_id: null },
  ]);
});

test('前から いる人：いまの目標を 登録した日から の目標とし、そのあとの 変更から 残る。流しなおしても 消えない', async () => {
  const { db: old, staff: token } = await openWithStaff({ upTo: '20261225150000_hoho_admin_data_minimization.sql' });
  const u = await person({ dailyGoalSteps: 3000 }, 20, old);
  const file = MIGRATIONS.find((f) => f.startsWith('20261225170000'));
  await old.db.exec(migrationSql(file));
  assert.deepEqual(await old.rows("select to_char(day, 'YYYY-MM-DD') as day, goal_steps from hoho.daily_goals"), [{ day: back(20), goal_steps: 3000 }]);
  await old.rpc('hoho_admin_set_goal', { p_token: token, p_user_id: u.id, p_goal: 5000 });
  const before = (await detail(u, old, token)).dayGoals;
  assert.deepEqual([before[back(1)], before[back(0)]], [3000, 5000]);
  for (const f of MIGRATIONS) await old.db.exec(migrationSql(f));
  assert.deepEqual((await detail(u, old, token)).dayGoals, before);
  // 引き金が 二重に なっていない
  assert.equal((await old.one("select count(*)::int as n from pg_trigger where tgrelid = 'hoho.app_users'::regclass and not tgisinternal")).n, 2);
  await old.close();
});

test('利用者を 消すと 目標の記録も 消える。ブラウザ（anon）から 表は 読めず、内部の関数は よべない', async () => {
  const u = await person({ name: '消える人' });
  await s.db.query('delete from hoho.app_users where id = $1', [u.id]);
  assert.equal((await s.rows('select 1 from hoho.daily_goals where user_id = $1', [u.id])).length, 0);
  await s.db.exec('set role anon');
  for (const sql of ['select * from hoho.daily_goals', 'delete from hoho.daily_goals', 'select hoho.goal_on_day(null, current_date)', 'select hoho.user_day_goals(null)'])
    await assert.rejects(s.db.query(sql), /permission denied/, sql);
  await s.db.exec('reset role');
  assert.deepEqual((await s.anonFunctions()).filter((f) => f.startsWith('hoho.')), []);
});

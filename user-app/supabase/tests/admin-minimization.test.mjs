// 管理者に 返す 項目を へらしても、画面の 数字が 変わらないことの テスト（監査指摘 M-03）
//   画面側の 計算（src/lib/health.ts・dates.ts）を そのまま 読みこんで、サーバーの 計算と くらべる

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { addDays, ageOn, dayKey } from '../../src/lib/dates.ts';
import { caloriesKcal, distanceKm, formatKcal, formatKm } from '../../src/lib/health.ts';
import { openDb } from './harness.mjs';

const PASSWORD = 'long-enough-pass';
const agreed = { agreed: true, changedAt: '2026-12-01T00:00:00Z' };
const SHARES = { p_shares: { facility: agreed, careManager: agreed } };
const HIDDEN = ['birthday', 'gender', 'heightCm', 'weightKg', 'letter', 'textSize', 'game', 'seed', 'nickname'];

let s;
let staff;
/** サーバーの 今日（日本の日付）を、端末の 0時の Date で */
let today;

/** 返事の 中の すべての キー（入れ子も） */
const keysIn = (v) => (v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => [k, ...keysIn(x)]) : []);

before(async () => {
  s = await openDb();
  await s.db.query("select hoho.upsert_admin_account('staff-a', $1, '田村', 'staff', 'てまり', 'temari')", [PASSWORD]);
  staff = (await s.rpc('hoho_admin_login', { p_id: 'staff-a', p_password: PASSWORD })).token;
  const [y, m, d] = (await s.one("select to_char(now() at time zone 'Asia/Tokyo', 'YYYY-MM-DD') as d")).d.split('-').map(Number);
  today = new Date(y, m - 1, d);
});
after(() => s.close());

const addDay = (userId, date, steps, device = '00000000-0000-4000-a000-0000000000d1') =>
  s.db.query('insert into hoho.daily_records (user_id, day, device_id, steps, recorded_at) values ($1, $2, $3, $4, now())', [userId, dayKey(date), device, steps]);

test('歩いた距離：身長 50〜250cm（0.1きざみ）・いろいろな歩数で、画面の 数字と 1つも ちがわない', async () => {
  const heights = Array.from({ length: 2001 }, (_, i) => (500 + i) / 10);
  const steps = [0, 1, 99, 100, 2345, 2790, 3210, 4202, 5000, 9999, 12345, 25000, 75000, 100000, 173205];
  const rows = await s.rows(
    'select h::float8 as h, n, hoho.distance_km(n, h)::float8 as km from unnest($1::numeric[]) h cross join unnest($2::int[]) n',
    [heights, steps],
  );
  assert.equal(rows.length, heights.length * steps.length);
  for (const r of rows) assert.equal(formatKm(r.km), formatKm(distanceKm(r.n, r.h)), `${r.n}歩 ${r.h}cm`);
});

test('歩いた距離：ちょうど 半分に なる歩数も、画面の 数字と 同じに 丸まる', async () => {
  // 歩幅 50cm（身長135cm）は 100歩で 0.05km。0.05km きざみの すべてを くらべる
  const rows = await s.rows('select n, hoho.distance_km(n, 135)::float8 as km from generate_series(0, 200000, 100) n');
  assert.equal(formatKm(distanceKm(500, 135)), '0.3');
  for (const r of rows) assert.equal(formatKm(r.km), formatKm(distanceKm(r.n, 135)), `${r.n}歩`);
});

test('消費カロリー：体重 10〜300kg（0.1きざみ）・いろいろな歩数で、画面の 数字と 1つも ちがわない', async () => {
  const weights = Array.from({ length: 2901 }, (_, i) => (100 + i) / 10);
  const steps = [0, 1, 50, 100, 2345, 2790, 3210, 4202, 5000, 9999, 12345, 25000, 50000, 100000, 173205];
  const rows = await s.rows(
    'select w::float8 as w, n, hoho.calories_kcal(n, w) as kcal from unnest($1::numeric[]) w cross join unnest($2::int[]) n',
    [weights, steps],
  );
  assert.equal(rows.length, weights.length * steps.length);
  for (const r of rows) assert.equal(formatKcal(r.kcal), formatKcal(caloriesKcal(r.n, r.w)), `${r.n}歩 ${r.w}kg`);
});

test('一覧と くわしい記録：年齢・距離・カロリーが、もとの値から 画面で 計算した 数と 同じ（誕生日の前日・当日・うるう日も）', async () => {
  const people = [
    { name: '山田 花子', birthday: '1947-05-03', heightCm: 152, weightKg: 50, steps: [3210, 0, 5120, 4980, 1200, 6020, 3333, 2790] },
    { name: '誕生日が きょう', birthday: dayKey(new Date(today.getFullYear() - 80, today.getMonth(), today.getDate())), heightCm: 163.5, weightKg: 61.7, steps: [987] },
    { name: '誕生日が あした', birthday: dayKey(addDays(new Date(today.getFullYear() - 80, today.getMonth(), today.getDate()), 1)), heightCm: 147, weightKg: 46.2, steps: [920, 11111] },
    { name: 'うるう日 生まれ', birthday: '1948-02-29', heightCm: 158.3, weightKg: 55.5, steps: [] },
  ];
  for (const p of people) {
    p.id = (await s.register({ name: p.name, birthday: p.birthday, heightCm: p.heightCm, weightKg: p.weightKg }, SHARES)).id;
    for (const [i, n] of p.steps.entries()) await addDay(p.id, addDays(today, -i), n);
  }
  // 2台で 歩いた日は 足した歩数から 計算する
  await addDay(people[0].id, today, 1111, '00000000-0000-4000-a000-0000000000d2');
  people[0].steps[0] += 1111;

  const list = await s.rpc('hoho_admin_list_users', { p_token: staff });
  assert.equal(list.status, 'ok');
  for (const p of people) {
    const [year, month, day] = p.birthday.split('-').map(Number);
    const age = ageOn({ year, month, day }, today);
    const steps = p.steps[0] ?? 0;
    const row = list.users.find((u) => u.id === p.id);
    const { user } = await s.rpc('hoho_admin_get_user', { p_token: staff, p_user_id: p.id });
    for (const u of [row, user]) {
      assert.equal(u.age, age, p.name);
      assert.equal(u.todaySteps, steps, p.name);
      assert.equal(formatKm(u.todayDistanceKm), formatKm(distanceKm(steps, p.heightCm)), p.name);
      assert.equal(formatKcal(u.todayKcal), formatKcal(caloriesKcal(steps, p.weightKg)), p.name);
    }
    assert.deepEqual(row.days, Object.fromEntries([0, 7].filter((i) => p.steps[i] !== undefined).map((i) => [dayKey(addDays(today, -i)), p.steps[i]])));
    assert.equal('dailyMetrics' in row, false);
    assert.deepEqual(Object.keys(user.dailyMetrics).sort(), p.steps.map((_, i) => dayKey(addDays(today, -i))).sort());
    for (const [i, n] of p.steps.entries()) {
      const m = user.dailyMetrics[dayKey(addDays(today, -i))];
      assert.equal(m.steps, n);
      assert.equal(user.days[dayKey(addDays(today, -i))], n);
      assert.equal(formatKm(m.distanceKm), formatKm(distanceKm(n, p.heightCm)));
      assert.equal(formatKcal(m.kcal), formatKcal(caloriesKcal(n, p.weightKg)));
    }
  }
});

test('年齢：1年の すべての日と 誕生日の 組み合わせで、画面の 数え方と 同じ', async () => {
  const birthdays = ['1947-05-03', '1948-02-29', '1950-03-01', '1940-12-31', '1941-01-01'];
  const rows = await s.rows(
    "select b::text as b, to_char(d, 'YYYY-MM-DD') as d, extract(year from age(d::date, b))::int as a from unnest($1::date[]) b cross join generate_series(date '2026-12-01', date '2028-03-31', interval '1 day') d",
    [birthdays],
  );
  for (const r of rows) {
    const [year, month, day] = r.b.split('-').map(Number);
    const [y, m, d] = r.d.split('-').map(Number);
    assert.equal(r.a, ageOn({ year, month, day }, new Date(y, m - 1, d)), `${r.b} 生まれ ${r.d}`);
  }
});

test('Figma の 数字：山田 花子さん（152cm・50kg）の 3,210歩は 1.8km・100kcal', async () => {
  assert.deepEqual(await s.one('select hoho.distance_km(3210, 152)::float8 as km, hoho.calories_kcal(3210, 50) as kcal'), { km: 1.8, kcal: 100 });
});

test('生年月日・性別・身長・体重・合言葉の文字・ゲームは、返事の どこにも ない', async () => {
  const u = await s.register({ name: '確かめる 人', birthday: '1939-08-17', heightCm: 143.7, weightKg: 41.3 }, SHARES);
  await addDay(u.id, today, 4321);
  const list = await s.rpc('hoho_admin_list_users', { p_token: staff });
  const detail = await s.rpc('hoho_admin_get_user', { p_token: staff, p_user_id: u.id });
  assert.equal(detail.status, 'ok');
  for (const reply of [list, detail]) {
    assert.deepEqual(keysIn(reply).filter((k) => HIDDEN.includes(k)), []);
    for (const raw of ['1939-08-17', '143.7', '41.3']) assert.ok(!JSON.stringify(reply).includes(raw), raw);
  }
});

test('35日より前の 記録は 返さない。監査の記録は 前と同じに 残る。見られない人は forbidden', async () => {
  const u = await s.register({ name: '長く 使う人' }, SHARES);
  await addDay(u.id, addDays(today, -34), 1000);
  await addDay(u.id, addDays(today, -35), 2000);
  const { user } = await s.rpc('hoho_admin_get_user', { p_token: staff, p_user_id: u.id });
  assert.deepEqual(user.days, { [dayKey(addDays(today, -34))]: 1000 });
  const hidden = await s.register({ name: '見せない人' });
  assert.equal((await s.rpc('hoho_admin_get_user', { p_token: staff, p_user_id: hidden.id })).status, 'forbidden');
  const last = await s.rows('select action, target_user_id from hoho.admin_audit_logs order by id desc limit 2');
  assert.deepEqual(last, [
    { action: 'get_user_forbidden', target_user_id: hidden.id },
    { action: 'get_user', target_user_id: u.id },
  ]);
});

test('ブラウザ（anon）から 新しい 内部の関数は よべない', async () => {
  await s.db.exec('set role anon');
  for (const f of ['distance_km(1, 150)', 'calories_kcal(1, 50)', 'js_round(0.5)', 'admin_user_json(null, current_date, true)'])
    await assert.rejects(s.db.query(`select hoho.${f}`), /permission denied/, f);
  await s.db.exec('reset role');
  assert.deepEqual((await s.anonFunctions()).filter((f) => f.startsWith('hoho.')), []);
});

// 全期間の 歩数の 合計・サーバーの いまの日時（監査 H-03）と、先に 登録した 同じ人が いるか（H-02）を 返す
// （20261225110000）の テスト（npm run test:sql）

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { migrationSql, newToken, openDb } from './harness.mjs';

const FILE = '20261225110000_hoho_pull_totals.sql';
let s;
before(async () => {
  s = await openDb();
});
after(() => s.close());

const DAY = 86_400_000;
const jst = (ms) => new Date(Date.now() + ms + 9 * 3_600_000).toISOString().slice(0, 10);
const day = (date, steps) => ({ type: 'day', date, steps, at: new Date().toISOString() });
const push = (token, changes) => s.rpc('hoho_push_changes', { p_token: token, p_changes: changes });
const pull = (token) => s.rpc('hoho_pull_user', { p_token: token });

/** 同じ人が 2台目の 端末で 入る */
async function secondDevice() {
  const token = newToken();
  const reply = await s.rpc('hoho_login_user', { p_name: '山田 花子', p_birthday: '1947-05-03', p_letter: 'H', p_device_id: randomUUID(), p_token: token });
  assert.equal(reply.status, 'ok');
  return token;
}

test('すべての端末・すべての日の 合計と、いまの日時を 返す。user の 中身は かわらない', async () => {
  const u = await s.register({}, { p_registered_at: new Date(Date.now() - 390 * DAY).toISOString() });
  const token = await secondDevice();
  await push(u.token, [day(jst(0), 3000), day(jst(-DAY), 500)]);
  await push(token, [day(jst(0), 2000)]);
  // 日ごとの 記録で 返らない くらい 古い日も 合計には 入る
  await s.db.query('insert into hoho.daily_records (user_id, device_id, day, steps, recorded_at) values ($1, $2, current_date - 500, 40000, now())', [u.id, u.deviceId]);
  const [a, b] = [await pull(u.token), await pull(token)];
  for (const r of [a, b]) {
    assert.equal(r.status, 'ok');
    assert.equal(r.stepsTotal, 45_500);
    assert.ok(Math.abs(Date.parse(r.now) - Date.now()) < 60_000);
    assert.equal(r.user.userId, u.id);
    assert.equal(r.user.days.reduce((n, d) => n + d.total, 0), 5500);
  }
  assert.deepEqual(a.user.days.at(-1), { date: jst(0), mine: 3000, total: 5000 });
  assert.deepEqual(b.user.days.at(-1), { date: jst(0), mine: 2000, total: 5000 });
  const payload = (await s.one('select hoho.user_payload($1, $2) as p', [u.id, u.deviceId])).p;
  assert.deepEqual(Object.keys(a.user).sort(), Object.keys(payload).sort());
});

test('まだ 歩いていない人は 0。合言葉が ちがえば 何も 返さない', async () => {
  const u = await s.register({ name: '川口 まり' });
  assert.equal((await pull(u.token)).stepsTotal, 0);
  assert.deepEqual(await pull(newToken()), { status: 'invalid_token' });
});

test('同じ人が もう一度 登録したら、あとの 記録にだけ「先に 登録した 記録が ある」と 答える', async () => {
  const profile = { name: '佐々木 トシ', birthday: '1944-11-20', letter: 'T' };
  const first = await s.register(profile);
  assert.equal((await pull(first.token)).hasOlder, false);
  // 空白・全角の ちがいは ログインと 同じに そろえる
  const second = await s.register({ ...profile, name: '佐々木\u3000トシ' });
  assert.equal((await pull(second.token)).hasOlder, true);
  assert.equal((await pull(first.token)).hasOlder, false);
  // hasOlder の とき、ログインは 先の 記録に つながる
  const login = await s.rpc('hoho_login_user', { p_name: profile.name, p_birthday: profile.birthday, p_letter: 'T', p_device_id: randomUUID(), p_token: newToken() });
  assert.equal(login.user.userId, first.id);
});

test('文字か 誕生日が ちがえば「ない」と 答える（同じ名前の人が いることは 知らせない）', async () => {
  await s.register({ name: '中村 ふみ', birthday: '1950-01-02', letter: 'F' });
  assert.equal((await pull((await s.register({ name: '中村 ふみ', birthday: '1950-01-02', letter: 'G' })).token)).hasOlder, false);
  assert.equal((await pull((await s.register({ name: '中村 ふみ', birthday: '1950-01-03', letter: 'F' })).token)).hasOlder, false);
});

test('文字を かえながら 何人も 登録して ためすと、当たっても 答えない', async () => {
  const target = { name: '小林 ハル', birthday: '1941-07-07' };
  await s.register({ ...target, letter: 'K' });
  const answers = [];
  for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') answers.push((await pull((await s.register({ ...target, letter })).token)).hasOlder);
  assert.deepEqual(answers, Array(26).fill(false));
  // つぎの日には また 答える
  await s.db.query("update hoho.app_users set created_at = created_at - interval '2 days' where name_key = hoho.name_key($1)", [target.name]);
  assert.equal((await pull((await s.register({ ...target, letter: 'K' })).token)).hasOlder, true);
});

test('何度 流しても 同じ。ブラウザから よべるのは そのまま', async () => {
  const before = await s.anonFunctions();
  await s.db.exec(migrationSql(FILE));
  assert.deepEqual(await s.anonFunctions(), before);
  assert.ok(before.includes('public.hoho_pull_user'));
});

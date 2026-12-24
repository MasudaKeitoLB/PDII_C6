// 時計が ずれた端末からの 変更（監査 M-05。20261225160000）の テスト（npm run test:sql）

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openDb } from './harness.mjs';

let s;
before(async () => {
  s = await openDb();
});
after(() => s.close());

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** 今から ms だけ ずれた 日時（マイナスは 前） */
const at = (ms) => new Date(Date.now() + ms).toISOString();
const sharesAt = (ms, agreed = true) => ({ facility: { agreed, changedAt: at(ms) }, careManager: { agreed, changedAt: at(ms) } });
const push = (u, changes) => s.rpc('hoho_push_changes', { p_token: u.token, p_changes: changes });
const shareOf = (u, target = 'facility') => s.one('select agreed, changed_at from hoho.share_consents where user_id = $1 and target = $2', [u.id, target]);
const userOf = (u) => s.one('select * from hoho.app_users where id = $1', [u.id]);
const stop = (ms, more = {}) => ({ type: 'share', target: 'facility', agreed: false, changedAt: at(ms), ...more });
const start = (ms, more = {}) => ({ ...stop(ms, more), agreed: true });

/** 60日前に 登録した人（見せる相手も その日に 決めた） */
async function oldUser() {
  const u = await s.register({}, { p_shares: sharesAt(-60 * DAY), p_registered_at: at(-60 * DAY) });
  assert.equal(u.reply.status, 'ok');
  return u;
}

for (const [label, skew] of [
  ['7日 進んだ', 7 * DAY],
  ['30日 おくれた', -30 * DAY],
  ['3年 進んだ', 1100 * DAY],
  ['6年 おくれた', -2200 * DAY],
]) {
  test(`${label}時計の 端末からでも、見せるのを やめる・目標・プロフィールが 届く`, async () => {
    // after：いまの版の 端末が 送る「さいごに サーバーと 話した日時」。前の版の 端末は 送らない
    for (const more of [{}, { after: at(-HOUR) }]) {
      const u = await oldUser();
      const r = await push(u, [
        stop(skew, more),
        { type: 'goal', dailyGoalSteps: 6500, changedAt: at(skew), ...more },
        { type: 'profile', profile: { nickname: 'はなちゃん' }, changedAt: at(skew), ...more },
      ]);
      assert.equal(r.status, 'ok');
      assert.equal(r.skipped, 0);
      assert.equal((await shareOf(u)).agreed, false);
      const row = await userOf(u);
      assert.equal(row.daily_goal_steps, 6500);
      assert.equal(row.nickname, 'はなちゃん');
      // 未来の 日時は 残さない（残すと、あとからの 変更が ずっと 負ける）
      for (const t of [(await shareOf(u)).changed_at, row.goal_changed_at, row.profile_changed_at]) assert.ok(t.getTime() <= Date.now() + 1000);
    }
  });

  test(`${label}時計の 端末で 登録しても 断られず、そのあと 見せるのを やめられる`, async () => {
    const u = await s.register({}, { p_shares: sharesAt(skew), p_registered_at: at(skew) });
    assert.equal(u.reply.status, 'ok');
    const r = await push(u, [stop(skew + 60_000)]);
    assert.equal(r.skipped, 0);
    assert.equal((await shareOf(u)).agreed, false);
  });
}

test('きょう 登録した人の、30日 おくれた時計の 別の端末からでも、見せるのを やめられる', async () => {
  for (const more of [{}, { after: at(-60_000) }]) {
    const u = await s.register({}, { p_shares: sharesAt(-HOUR), p_registered_at: at(-HOUR) });
    assert.equal((await push(u, [stop(-30 * DAY, more)])).skipped, 0);
    assert.equal((await shareOf(u)).agreed, false);
  }
});

test('時計が 進んだ端末でも、やめたあとで また 見せるように できる', async () => {
  const u = await oldUser();
  const first = await push(u, [stop(7 * DAY, { after: at(-HOUR) })]);
  await push(u, [start(7 * DAY + 5000, { after: first.received_at })]);
  assert.equal((await shareOf(u)).agreed, true);
  // その端末が 知らない間に、別の端末で やめていたら、見せないまま
  const second = await push(u, [stop(-1000, { after: first.received_at })]);
  await push(u, [stop(0, { after: second.received_at })]);
  await push(u, [start(7 * DAY, { after: first.received_at })]);
  assert.equal((await shareOf(u)).agreed, false);
});

test('正しい時計の 別の端末で あとから 見せるように したら、ためてあった 古い「やめる」では もどらない', async () => {
  const u = await oldUser();
  await push(u, [start(-2 * HOUR, { after: at(-3 * HOUR) })]);
  const r = await push(u, [stop(-5 * HOUR, { after: at(-6 * HOUR) })]);
  assert.equal(r.skipped, 0);
  assert.equal((await shareOf(u)).agreed, true);
});

test('あとから 変えた 目標・プロフィールも、ためてあった 古い変更では もどらない', async () => {
  const u = await oldUser();
  await push(u, [{ type: 'goal', dailyGoalSteps: 3000, changedAt: at(-HOUR) }, { type: 'profile', profile: { nickname: 'あたらしい' }, changedAt: at(-HOUR) }]);
  await push(u, [
    { type: 'goal', dailyGoalSteps: 9000, changedAt: at(-5 * HOUR), after: at(-6 * HOUR) },
    { type: 'profile', profile: { nickname: 'ふるい' }, changedAt: at(-5 * HOUR), after: at(-6 * HOUR) },
  ]);
  const row = await userOf(u);
  assert.equal(row.daily_goal_steps, 3000);
  assert.equal(row.nickname, 'あたらしい');
});

test('迷ったら「見せない」：同じ日時なら やめるほう。日時が あてにならない「見せる」は 通さない', async () => {
  const same = at(-HOUR);
  for (const order of [[true, false], [false, true]]) {
    const u = await oldUser();
    for (const agreed of order) await push(u, [{ type: 'share', target: 'facility', agreed, changedAt: same, after: at(-2 * HOUR) }]);
    assert.equal((await shareOf(u)).agreed, false, `順番：${order}`);
  }
  // 前の版の 端末の、とても 古い日時：やめる は 届き、見せる は 届かない
  const u = await oldUser();
  await push(u, [stop(-HOUR)]);
  await push(u, [start(-30 * DAY)]);
  assert.equal((await shareOf(u)).agreed, false);
});

test('前に 入ってしまった 未来の日時が あっても、あとからの 変更が 負けない', async () => {
  const u = await oldUser();
  await s.db.query("update hoho.share_consents set changed_at = now() + interval '90 days' where user_id = $1", [u.id]);
  await s.db.query("update hoho.app_users set goal_changed_at = now() + interval '90 days', profile_changed_at = now() + interval '90 days' where id = $1", [u.id]);
  const now = { after: at(-1000) };
  await push(u, [stop(0, now), { type: 'goal', dailyGoalSteps: 2500, changedAt: at(0), ...now }, { type: 'profile', profile: { nickname: 'なおった' }, changedAt: at(0), ...now }]);
  assert.equal((await shareOf(u)).agreed, false);
  assert.equal((await userOf(u)).daily_goal_steps, 2500);
  assert.equal((await userOf(u)).nickname, 'なおった');
});

test('同じ変更を 何度 送っても 同じ結果', async () => {
  const u = await oldUser();
  const batch = [stop(-1000, { after: at(-HOUR) }), { type: 'day', date: new Date(Date.now() + 9 * HOUR).toISOString().slice(0, 10), steps: 1200, at: at(0) }];
  for (let i = 0; i < 3; i++) assert.equal((await push(u, batch)).skipped, 0);
  assert.equal((await shareOf(u)).agreed, false);
  assert.equal((await s.one('select sum(steps)::integer as n from hoho.daily_records where user_id = $1', [u.id])).n, 1200);
});

test('値が おかしいものだけを とばし、どれを とばしたかを 返す。ほかの項目は 受けとる', async () => {
  const u = await oldUser();
  const r = await push(u, [
    { type: 'goal', dailyGoalSteps: -999, changedAt: at(0) },
    { type: 'goal', dailyGoalSteps: 50, changedAt: at(0) },
    { type: 'day', date: '1900-01-01', steps: 10, at: at(0) },
    { type: 'nazo' },
    { type: 'share', target: 'dareka', agreed: false, changedAt: at(0) },
    { type: 'share', target: 'facility', changedAt: at(0) },
    { type: 'profile', profile: { heightCm: 999 }, changedAt: at(0) },
    { type: 'profile', profile: { nickname: 'あ'.repeat(21) }, changedAt: at(0) },
    { type: 'share', target: 'facility', agreed: false },
    { type: 'day', date: new Date(Date.now() + 9 * HOUR).toISOString().slice(0, 10), steps: 100_001, at: at(0) },
    stop(0),
  ]);
  assert.equal(r.status, 'ok');
  assert.equal(r.skipped, 10);
  assert.deepEqual(r.skippedIndexes, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(r.skippedTypes, ['goal', 'goal', 'day', 'nazo', 'share', 'share', 'profile', 'profile', 'share', 'day']);
  assert.equal((await shareOf(u)).agreed, false);
  assert.equal((await userOf(u)).daily_goal_steps, 5000);
});

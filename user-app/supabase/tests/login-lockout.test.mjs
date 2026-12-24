// ログインの まちがいの 数え方の テスト（監査指摘 H-04）
//   ほかの人が 本人を 締め出せないこと と、総当たりが 抑えられること の 両方を 確かめる

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { newToken, openDb } from './harness.mjs';

const PASSWORD = 'long-enough-pass';
const ATTACKER = '203.0.113.99';
const HOME = '198.51.100.10';
const FACILITY = '192.0.2.50';
const from = (ip) => ({ headers: { 'cf-connecting-ip': ip, 'x-forwarded-for': ip } });
/** n番目の 攻撃の 場所（ぜんぶ ちがう アドレス） */
const bot = (n) => from(`198.18.${Math.floor(n / 250)}.${(n % 250) + 1}`);
/** n番目の まちがった 誕生日 */
const wrongDay = (n) => new Date(Date.UTC(1930, 0, 1 + n)).toISOString().slice(0, 10);

let s;
const login = (over = {}, call = from(HOME)) =>
  s.rpc('hoho_login_user', { p_name: '山田 花子', p_birthday: '1947-05-03', p_letter: 'H', p_device_id: randomUUID(), p_token: newToken(), ...over }, call);
const admin = (over = {}, call = from(HOME)) => s.rpc('hoho_admin_login', { p_id: 'temari-tamura01', p_password: PASSWORD, ...over }, call);
/** 時計の かわりに、記録のほうを 昔へ ずらす */
const passSeconds = (n) =>
  s.db.query(
    "update hoho.login_attempts set locked_until = locked_until - $1 * interval '1 second', window_started_at = window_started_at - $1 * interval '1 second', updated_at = updated_at - $1 * interval '1 second'",
    [n],
  );
const clear = () => s.db.exec('delete from hoho.login_attempts; delete from hoho.login_known_sources;');

before(async () => {
  s = await openDb();
  await s.register();
  await s.db.query("select hoho.upsert_admin_account('temari-tamura01', $1, '田村 美咲', 'staff', 'てまり', 'temari')", [PASSWORD]);
});
beforeEach(clear);
after(() => s.close());

test('利用者：ほかの場所から 5回 まちがえられても、本人は はじめての端末でも 入れる。まちがえた場所だけが 待たされる', async () => {
  for (let i = 0; i < 5; i += 1) assert.equal((await login({ p_birthday: wrongDay(i) }, from(ATTACKER))).status, 'no');
  const blocked = await login({}, from(ATTACKER));
  assert.equal(blocked.status, 'wait');
  assert.ok(blocked.seconds > 0 && blocked.seconds <= 60);
  assert.equal((await login()).status, 'ok');
});

test('管理者：ほかの場所から 5回 まちがえられても、本人は 入れる。いないIDでも 同じ動き', async () => {
  for (const p_id of ['temari-tamura01', 'いないID']) {
    for (let i = 0; i < 5; i += 1) assert.equal((await admin({ p_id, p_password: `ちがう${i}` }, from(ATTACKER))).status, 'no');
    assert.equal((await admin({ p_id }, from(ATTACKER))).status, 'wait');
  }
  assert.equal((await admin()).status, 'ok');
});

test('同じ場所からの 待ち時間は 1・2・4・8・15・15分と のび、どれだけ 続けても 計算が あふれない', async () => {
  const waits = [];
  for (let round = 0; round < 6; round += 1) {
    for (let i = 0; i < 5; i += 1) await login({ p_birthday: wrongDay(round * 5 + i) }, from(ATTACKER));
    const { seconds } = await login({}, from(ATTACKER));
    waits.push(Math.round(seconds / 60));
    // B（場所だけ）の 待ちを のぞいて、A だけを 見る
    await s.db.exec('update hoho.login_attempts set fail_count = 0 where fail_count > 0');
    await passSeconds(seconds);
  }
  assert.deepEqual(waits, [1, 2, 4, 8, 15, 15]);
  await s.db.exec('update hoho.login_attempts set lock_level = 100000, fail_count = 4, locked_until = null');
  assert.equal((await login({ p_birthday: wrongDay(1) }, from(ATTACKER))).status, 'no');
  assert.equal((await login({}, from(ATTACKER))).status, 'wait');
});

test('1つの場所から 名前や IDを かえながら ためすと、20回で その場所が 待たされる。ほかの場所は 入れる', async () => {
  for (let i = 0; i < 20; i += 1) assert.equal((await login({ p_name: `だれか ${i}` }, from(ATTACKER))).status, 'no');
  assert.equal((await login({ p_name: 'あたらしい 名前' }, from(ATTACKER))).status, 'wait');
  assert.equal((await login()).status, 'ok');
  for (let i = 0; i < 20; i += 1) assert.equal((await admin({ p_id: `dareka-${i}` }, from(ATTACKER))).status, 'no');
  assert.equal((await admin({}, from(ATTACKER))).status, 'wait');
  assert.equal((await admin()).status, 'ok');
});

test('施設の Wi-Fi で 大ぜいが 4回ずつ まちがえてから 入っても、その場所は 待たされない', async () => {
  for (let i = 0; i < 10; i += 1) {
    const name = `きょうしつ ${'あいうえおかきくけこ'[i]}`;
    await s.register({ name, birthday: '1950-01-01', letter: null });
    for (let k = 0; k < 4; k += 1) assert.equal((await login({ p_name: name, p_birthday: wrongDay(k) }, from(FACILITY))).status, 'no');
    assert.equal((await login({ p_name: name, p_birthday: '1950-01-01' }, from(FACILITY))).status, 'ok', `${i}人目が 入れない`);
  }
});

test('1つの場所から まる1日 ねらいつづけても：ためせるのは 520回まで、本人は いつでも はじめての端末から 入れる', async () => {
  let guesses = 0;
  let seconds = 0;
  let checks = 0;
  while (seconds < 86_400) {
    const r = await login({ p_birthday: wrongDay(guesses) }, from(ATTACKER));
    if (r.status === 'no') guesses += 1;
    else {
      // 待っている間に 本人が 入る（前に 入った しるしは 毎回 消して、はじめての端末・場所に する）
      assert.equal((await login({}, from(HOME))).status, 'ok', `${seconds}秒後に 本人が 締め出された`);
      await s.db.exec('delete from hoho.login_known_sources; delete from hoho.user_tokens');
      checks += 1;
      await passSeconds(r.seconds);
      seconds += r.seconds;
    }
  }
  assert.ok(checks > 50);
  assert.ok(guesses <= 520, `1日に ${guesses}回 ためせた`);
});

test('たくさんの場所から まる1日 ねらわれても：ためせる回数は 抑えられ、前に使った 端末・場所の 本人は 入れる', async () => {
  const device = randomUUID();
  assert.equal((await login({ p_device_id: device }, from(HOME))).status, 'ok');
  let guesses = 0;
  let n = 0;
  for (let minute = 0; minute < 1440; minute += 15) {
    for (;;) {
      const r = await login({ p_birthday: wrongDay(n) }, bot(n % 5000));
      n += 1;
      if (r.status === 'no') guesses += 1;
      else break;
    }
    // ふだんの端末で はじめての場所から ／ はじめての端末で いつもの場所から
    assert.equal((await login({ p_device_id: device }, bot(6000 + minute))).status, 'ok');
    assert.equal((await login({}, from(HOME))).status, 'ok');
    await passSeconds(900);
  }
  assert.ok(guesses <= 1300, `1日に ${guesses}回 ためせた`);
});

test('アカウント全体で 待たせている間は、正しい組み合わせでも 知らない場所には 当たったと 知らせない。回数も 同じように 数える', async () => {
  for (let i = 0; i < 50; i += 1) await login({ p_birthday: wrongDay(i) }, bot(i));
  const right = [];
  const wrong = [];
  for (let i = 0; i < 6; i += 1) {
    right.push(await login({}, bot(900)));
    wrong.push(await login({ p_birthday: wrongDay(1) }, bot(901)));
  }
  assert.deepEqual(right.map((r) => r.status), Array(6).fill('wait'));
  assert.deepEqual(right.map((r) => Object.keys(r).join()), wrong.map((r) => Object.keys(r).join()));
  right.forEach((r, i) => assert.ok(Math.abs(r.seconds - wrong[i].seconds) <= 1, '待ち時間で 見分けられる'));
});

test('アカウント全体で 待たせている間も、前に使った端末からの 当てずっぽうは 5回で 止まる', async () => {
  const device = randomUUID();
  await login({ p_device_id: device }, from(HOME));
  for (let i = 0; i < 50; i += 1) await login({ p_birthday: wrongDay(i) }, bot(i));
  for (let i = 0; i < 5; i += 1) assert.equal((await login({ p_device_id: device, p_birthday: wrongDay(i) }, from(HOME))).status, 'wait');
  assert.equal((await login({ p_device_id: device }, from(HOME))).status, 'wait', '6回目は 当たっても 通さない');
});

test('同じ名前で 登録した人が、自分のログインを はさんでも 回数は 消えない', async () => {
  await s.register({ name: '鈴木 和子', birthday: '1950-02-02', letter: 'S' });
  await s.register({ name: '鈴木 和子', birthday: '1980-01-01', letter: 'A' });
  let tried = 0;
  for (let i = 0; i < 40; i += 1) {
    if ((await login({ p_name: '鈴木 和子', p_birthday: wrongDay(i) }, from(ATTACKER))).status === 'no') tried += 1;
    if (i % 4 === 3) await login({ p_name: '鈴木 和子', p_birthday: '1980-01-01', p_letter: 'A' }, from(ATTACKER));
  }
  assert.equal(tried, 5);
});

test('自分のアカウントで 入っても、ほかの人への 当てずっぽうの 回数（場所だけ）は 消えない', async () => {
  let tried = 0;
  for (let i = 0; i < 60; i += 1) {
    if ((await login({ p_name: `だれか ${i}` }, from(ATTACKER))).status === 'no') tried += 1;
    if (i % 4 === 3) await login({}, from(ATTACKER));
  }
  assert.equal(tried, 20);
});

test('送り手が 書ける ヘッダーを かえても、別の場所には 見えない', async () => {
  // x-forwarded-for の 先頭と x-real-ip を 毎回 かえる
  for (let i = 0; i < 5; i += 1)
    await login({ p_birthday: wrongDay(i) }, { headers: { 'cf-connecting-ip': ATTACKER, 'x-forwarded-for': `198.18.9.${i + 1}, ${ATTACKER}`, 'x-real-ip': `198.18.8.${i + 1}` } });
  assert.equal((await login({}, { headers: { 'cf-connecting-ip': ATTACKER, 'x-forwarded-for': '198.18.9.77', 'x-real-ip': '198.18.8.77' } })).status, 'wait');
  // cf-connecting-ip が ないときは、いちばん うしろ
  await clear();
  for (let i = 0; i < 5; i += 1) await login({ p_birthday: wrongDay(i) }, { headers: { 'x-forwarded-for': `198.18.9.${i + 1}, ${ATTACKER}` } });
  assert.equal((await login({}, { headers: { 'x-forwarded-for': `198.18.9.77, ${ATTACKER}` } })).status, 'wait');
  assert.equal((await login({}, { headers: { 'x-forwarded-for': HOME } })).status, 'ok');
});

test('場所の 見分け方：IPv6 は /64 で まとめ、内側の アドレス・こわれた値・ヘッダーなしは「わからない」に なる', async () => {
  const key = async (headers) => {
    await s.db.query("select set_config('request.headers', $1, false)", [typeof headers === 'string' ? headers : JSON.stringify(headers)]);
    return (await s.one('select hoho.client_ip_key() as k')).k;
  };
  const cf = (ip) => key({ 'cf-connecting-ip': ip });
  assert.match(await cf(ATTACKER), /^[0-9a-f]{64}$/);
  assert.equal(await cf('2001:db8:1:2:aaaa::1'), await cf('2001:db8:1:2:bbbb::9'));
  assert.notEqual(await cf('2001:db8:1:2::1'), await cf('2001:db8:1:3::1'));
  assert.equal(await cf('::ffff:203.0.113.99'), await cf(ATTACKER));
  assert.notEqual(await cf(ATTACKER), await cf(HOME));
  for (const ip of ['10.0.0.1', '192.168.1.5', '172.18.0.2', '127.0.0.1', '100.64.0.9', '::1', 'fd00::1', 'こわれた値', '999.1.1.1', '']) assert.equal(await cf(ip), null, ip);
  for (const raw of ['{}', '', 'JSONではない', '[]', 'null', '"x"']) assert.equal(await key(raw), null, raw);
});

test('場所が わからないときは 前と同じ アカウントごとの 数え方に なり、場所だけの 数え方で 全員を 止めない', async () => {
  const none = { headers: {} };
  for (let i = 0; i < 30; i += 1) assert.equal((await login({ p_name: `だれか ${i}` }, none)).status, 'no');
  for (let i = 0; i < 5; i += 1) assert.equal((await login({ p_birthday: wrongDay(i) }, none)).status, 'no');
  assert.equal((await login({}, none)).status, 'wait');
  assert.equal((await login({}, from(HOME))).status, 'ok');
});

test('管理者：たくさんの場所から ねらわれても、前に 入った場所からは 入れる。はじめての場所は 待たされる', async () => {
  assert.equal((await admin()).status, 'ok');
  for (let i = 0; i < 50; i += 1) assert.equal((await admin({ p_password: `ちがう${i}` }, bot(i))).status, 'no');
  assert.equal((await admin({}, bot(900))).status, 'wait');
  assert.equal((await admin()).status, 'ok');
});

test('生の IPアドレスは どの表にも 残らない', async () => {
  await login({ p_birthday: wrongDay(1) }, from(ATTACKER));
  await admin({ p_password: 'ちがう' }, from(ATTACKER));
  await login({}, from(HOME));
  await admin({}, from(HOME));
  const tables = await s.rows("select tablename as t from pg_tables where schemaname = 'hoho'");
  assert.ok(tables.some((r) => r.t === 'login_known_sources'));
  for (const { t } of tables) {
    const text = JSON.stringify(await s.rows(`select * from hoho.${t}`));
    assert.ok(!text.includes(ATTACKER) && !text.includes(HOME), `${t} に IPアドレスが ある`);
  }
  for (const r of await s.rows('select key_hash from hoho.login_attempts union all select key_hash from hoho.login_known_sources')) assert.match(r.key_hash, /^[0-9a-f]{64}$/);
});

test('前からの働き：文字を 決めた人は 文字が いる・180日の 期限・古い記録の 片づけ', async () => {
  assert.equal((await login({ p_letter: null })).status, 'no');
  assert.equal((await login({ p_letter: 'X' })).status, 'no');
  assert.equal((await login({ p_letter: 'h' })).status, 'no');
  const token = newToken();
  assert.equal((await login({ p_token: token })).status, 'ok');
  const pull = async () => (await s.rpc('hoho_pull_user', { p_token: token })).status;
  assert.equal(await pull(), 'ok');
  const left = await s.one("select expires_at > now() + interval '179 days' and expires_at <= now() + interval '180 days' as ok from hoho.user_tokens where token_hash = hoho.sha256_hex($1)", [token]);
  assert.equal(left.ok, true);
  await s.db.query("update hoho.user_tokens set expires_at = now() - interval '1 second' where token_hash = hoho.sha256_hex($1)", [token]);
  assert.equal(await pull(), 'invalid_token');
  assert.equal((await login({ p_token: token })).status, 'ok');
  assert.equal(await pull(), 'ok');
  // ほかの人の 合言葉は 取れない
  const other = await s.register({ name: '佐藤 一郎', letter: null });
  assert.equal((await login({ p_token: other.token })).status, 'no');

  await login({ p_name: 'むかしの人' }, from(ATTACKER));
  await s.db.exec("update hoho.login_attempts set updated_at = now() - interval '2 days'; update hoho.login_known_sources set last_ok_at = now() - interval '181 days'");
  await login({ p_name: 'いまの人' }, from(ATTACKER));
  assert.equal((await s.one('select count(*)::int as n from hoho.login_attempts')).n, 3);
  assert.equal((await s.one('select count(*)::int as n from hoho.login_known_sources')).n, 0);
});

test('ブラウザ（anon）から 新しい表は 読めず、数える関数も よべない', async () => {
  await s.db.exec('set role anon');
  for (const t of ['login_attempts', 'login_known_sources', 'server_secrets']) await assert.rejects(s.db.query(`select * from hoho.${t}`), /permission denied/);
  for (const f of ['client_ip_key()', "login_wait('x')", 'clean_login_records()', "forgive_login_failures('x', 'x')", "remember_source('x')", "count_login_failure('x', 'x', 'x')"])
    await assert.rejects(s.db.query(`select hoho.${f}`), /permission denied/);
  await s.db.exec('reset role');
});

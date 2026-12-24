// ともだち（S-03）・いっしょに歩く会（S-04）・ありがとう（S-05）の サーバー側の テスト（npm run test:sql）
// 20261226100000_hoho_social.sql

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { DEMO_CLUBS, demoCall, newDemo } from '../../src/lib/socialDemo.ts';
import { parseHome } from '../../src/lib/socialParse.ts';
import { CLUB_GOALS, CLUB_NAMES, DAMM, REPORT_REASONS, SOCIAL_RULES, THANKS, codeFrom, codeOk } from '../../src/lib/socialRules.ts';
import { migrationSql, newToken, openDb } from './harness.mjs';

const FILE = '20261226100000_hoho_social.sql';
let s;
before(async () => {
  s = await openDb();
});
after(() => s.close());

// ---------- 道具 ----------

let serial = 0;
/** 登録した人。call('home') のように、hoho_social_ を はぶいて よべる */
async function person(over = {}) {
  serial += 1;
  const r = await s.register({ name: `本名 ${serial}`, nickname: `ひと${serial}`, ...over });
  assert.equal(r.reply.status, 'ok');
  const call = (name, args = {}) => s.rpc(`hoho_social_${name}`, { p_token: r.token, ...args });
  return { ...r, call, home: () => call('home') };
}
/** ともだち番号も 作った人 */
async function member(over) {
  const p = await person(over);
  p.number = (await p.call('number', { p_action: 'create' })).number;
  return p;
}
const ask = (from, to) => from.call('request', { p_number: to.number });
const nameOf = async (p) => (await s.one('select nickname from hoho.app_users where id = $1', [p.id])).nickname;
/** me の 画面で、相手を 指す しるし。申しこみ・ともだち・会・受け取らない人 の どこかに 出ているもの */
async function refOf(me, other) {
  const name = await nameOf(other);
  const h = await me.home();
  const found = [...h.incoming, ...h.friends, ...(h.club?.members ?? []), ...h.thanks.map((t) => t.from), ...h.blocked].find((x) => x.nickname === name);
  assert.ok(found, `${name} が 見えない`);
  return found.id;
}
async function befriend(a, b) {
  assert.equal((await ask(a, b)).status, 'ok');
  assert.equal((await b.call('answer', { p_person: await refOf(b, a), p_accept: true })).status, 'ok');
}
const makeClub = async (p, { name = 'sakura', goal = 50_000, open = false } = {}) => {
  assert.equal((await p.call('club_create', { p_name: name, p_goal: goal, p_open: open })).status, 'ok');
  return (await p.home()).club.number;
};
const join = (p, number) => p.call('club_join', { p_number: number });
/** 日本時間の きょうから n日前に 歩いた 歩数 */
const walk = (p, daysAgo, steps, device = p.deviceId) =>
  s.db.query(
    'insert into hoho.daily_records (user_id, day, device_id, steps, recorded_at) values ($1, hoho.tokyo_today() - $2::integer, $3, $4, now()) on conflict (user_id, day, device_id) do update set steps = excluded.steps',
    [p.id, daysAgo, device, steps],
  );
/** 会に n日前に 入ったことに する */
const joinedAgo = (p, days) => s.db.query('update hoho.club_members set joined_on = hoho.tokyo_today() - $2::integer where user_id = $1', [p.id, days]);
/** 使った 回数を 前の日の ものに する */
const newDay = async (p) => {
  await s.db.query('delete from hoho.social_usage where user_id = $1 and day < hoho.tokyo_today()', [p.id]);
  await s.db.query('update hoho.social_usage set day = day - 1 where user_id = $1', [p.id]);
};
const count = async (sql, params) => Number((await s.one(`select count(*) as n from ${sql}`, params)).n);

// ---------- アプリ側と 同じ 決まりか ----------

test('決まりの 数・種類・番号の計算が、アプリ側（socialRules.ts）と 同じ', async () => {
  for (const [key, value] of Object.entries(SOCIAL_RULES)) {
    assert.equal((await s.one('select hoho.social_rule($1) as v', [key])).v, value, key);
  }
  assert.equal((await s.one("select hoho.social_rule('nai') as v")).v, null);
  assert.ok((await s.one("select pg_get_functiondef('hoho.social_check'::regproc) as d")).d.includes(DAMM));
  for (let i = 0; i < 30; i++) {
    const f = (await s.one('select hoho.social_new_code(0) as c')).c;
    const c = (await s.one('select hoho.social_new_code(5) as c')).c;
    assert.ok(codeOk(f, 'friend') && !codeOk(f, 'club'), f);
    assert.ok(codeOk(c, 'club') && !codeOk(c, 'friend'), c);
    assert.equal((await s.one('select hoho.social_code_ok($1, 0) as ok', [codeFrom(f.slice(0, 8), 'friend')])).ok, true);
  }

  const a = await member();
  const b = await member();
  await befriend(a, b);
  const ref = await refOf(a, b);
  for (const t of THANKS) {
    await newDay(a);
    assert.equal((await a.call('thank', { p_person: ref, p_kind: t.id })).status, 'ok', t.id);
  }
  for (const n of CLUB_NAMES) {
    await newDay(a);
    await makeClub(a, { name: n.id });
    await a.call('club_leave');
  }
  for (const g of CLUB_GOALS) {
    await newDay(a);
    await makeClub(a, { goal: g.steps });
    await a.call('club_leave');
  }
  for (const r of REPORT_REASONS) {
    assert.deepEqual(await a.call('block', { p_person: ref, p_reason: r.id }), { status: 'ok', reported: true }, r.id);
  }
});

// ---------- 権限と 本人の 確かめ ----------

const RPCS = {
  home: {},
  number: { p_action: 'create' },
  request: { p_number: codeFrom('12345678', 'friend') },
  answer: { p_person: randomUUID(), p_accept: true },
  remove: { p_person: randomUUID() },
  block: { p_person: randomUUID() },
  unblock: { p_person: randomUUID() },
  thank: { p_person: randomUUID(), p_kind: 'arigatou' },
  thank_club: { p_kind: 'arigatou' },
  clubs: {},
  club_find: { p_number: codeFrom('12345678', 'club') },
  club_create: { p_name: 'sakura', p_goal: 50_000, p_open: true },
  club_join: { p_number: codeFrom('12345678', 'club') },
  club_leave: {},
};

test('ブラウザから よべるのは 公開の 関数だけ。補助の 関数と 表には さわれない', async () => {
  const open = (await s.anonFunctions()).filter((f) => f.includes('social'));
  assert.deepEqual(open.sort(), Object.keys(RPCS).map((n) => `public.hoho_social_${n}`).sort());

  const tables = ['social_profiles', 'social_refs', 'friend_links', 'friend_requests', 'social_blocks', 'thanks', 'social_usage', 'clubs', 'club_members', 'social_reports'];
  const secured = await s.rows("select relname from pg_class where relnamespace = 'hoho'::regnamespace and relkind = 'r' and relrowsecurity and relname = any($1)", [tables]);
  assert.equal(secured.length, tables.length);
  for (const role of ['anon', 'authenticated']) {
    await s.db.exec(`set role ${role}`);
    try {
      for (const t of tables) {
        await assert.rejects(s.db.query(`select * from hoho.${t}`), /permission denied/, t);
        await assert.rejects(s.db.query(`delete from hoho.${t}`), /permission denied/, t);
      }
      for (const f of ['social_report_list()', "social_card('00000000-0000-4000-8000-000000000000')", 'social_new_code(0)']) {
        await assert.rejects(s.db.query(`select hoho.${f}`), /permission denied/, f);
      }
      if (role === 'authenticated') await assert.rejects(s.db.query("select public.hoho_social_home('x')"), /permission denied/);
    } finally {
      await s.db.exec('reset role');
    }
  }
});

test('合言葉が ちがう・取り消された・期限が すぎた ときは、どの 関数も invalid_token だけを 返す', async () => {
  const revoked = await member();
  await s.db.query('update hoho.user_tokens set revoked_at = now() where user_id = $1', [revoked.id]);
  const old = await member();
  await s.db.query("update hoho.user_tokens set expires_at = now() - interval '1 second' where user_id = $1", [old.id]);
  for (const token of [null, '', 'x', newToken(), revoked.token, old.token]) {
    for (const [name, args] of Object.entries(RPCS)) {
      assert.deepEqual(await s.rpc(`hoho_social_${name}`, { p_token: token, ...args }), { status: 'invalid_token' }, name);
    }
  }
});

test('ほかの人の しるしを 使っても、見る・つながる・送る・やめさせる ことは できない', async () => {
  const [a, b, evil] = [await member(), await member(), await member()];
  await ask(a, b);
  const aSeenByB = await refOf(b, a);
  // b あての 申しこみに、evil が 代わりに 答える
  assert.equal((await evil.call('answer', { p_person: aSeenByB, p_accept: true })).status, 'gone');
  assert.deepEqual((await evil.home()).friends, []);
  await b.call('answer', { p_person: aSeenByB, p_accept: true });

  for (const ref of [aSeenByB, a.id, b.id]) {
    assert.equal((await evil.call('thank', { p_person: ref, p_kind: 'arigatou' })).status, 'gone');
    assert.equal((await evil.call('block', { p_person: ref, p_reason: 'name' })).status, 'gone');
    assert.equal((await evil.call('remove', { p_person: ref })).status, 'ok');
    assert.equal((await evil.call('unblock', { p_person: ref })).status, 'ok');
  }
  assert.equal((await b.home()).friends.length, 1);
  assert.equal((await a.home()).friends.length, 1);
  assert.equal((await b.home()).thanks.length, 0);
  assert.equal(await count('hoho.social_reports where reporter_id = $1', [evil.id]), 0);

  // しるしは 見る人ごとに ちがうので、見せ合っても 同じ人だと 分からない
  const c = await member();
  await ask(a, c);
  assert.notEqual(await refOf(c, a), aSeenByB);
});

// ---------- 返事に 入っては いけないもの ----------

const PERSON_KEYS = ['id', 'level', 'look', 'nickname'];
/** 返事の 形を すみまで 見る。決めた 名前の 項目 だけで できているか */
function checkHome(h) {
  const isPerson = (x, where) => {
    assert.deepEqual(Object.keys(x).sort(), PERSON_KEYS, where);
    assert.deepEqual(Object.keys(x.look).sort(), ['cloth', 'hat', 'tool'], where);
  };
  assert.deepEqual(Object.keys(h).sort(), ['accepts', 'blocked', 'club', 'friends', 'incoming', 'number', 'outgoing', 'status', 'thanks', 'thanksClubLeft', 'thanksLeft']);
  h.friends.forEach((x) => isPerson(x, 'friends'));
  h.incoming.forEach((x) => isPerson(x, 'incoming'));
  h.outgoing.forEach((x) => assert.deepEqual(Object.keys(x).sort(), ['number', 'sentAt']));
  h.blocked.forEach((x) => assert.deepEqual(Object.keys(x).sort(), ['id', 'nickname']));
  h.thanks.forEach((x) => {
    assert.deepEqual(Object.keys(x).sort(), ['at', 'from', 'kind']);
    isPerson(x.from, 'thanks');
  });
  if (h.club) {
    assert.deepEqual(Object.keys(h.club).sort(), ['goal', 'hidden', 'made', 'members', 'name', 'number', 'open', 'people', 'steps']);
    h.club.members.forEach((x) => isPerson(x, 'club'));
  }
}

test('どの 返事にも、本名・誕生日・体の情報・歩数・施設・文字・利用者ID・端末・使った時刻が 入らない', async () => {
  const secret = await member({
    name: 'ひみつ 太郎', birthday: '1939-11-23', letter: 'Q', nickname: 'たろう', heightCm: 163.5, weightKg: 71.5,
    dailyGoalSteps: 7319, facilityId: 'himitsu-shisetsu', careManagerId: 'himitsu-cm', textSize: 'xlarge',
  });
  await s.db.query(
    'insert into hoho.game_records (user_id, seed, total_steps, lap, pos, level, exp, points, updated_at) values ($1, 987654321, 8642097, 3, 7531, 12, 41, 5309, now()) on conflict (user_id) do update set seed = 987654321, total_steps = 8642097, lap = 3, pos = 7531, level = 12, exp = 41, points = 5309',
    [secret.id],
  );
  await secret.call('home', { p_look: { hat: 'hat-sakura', cloth: 'cloth-kon', tool: null, changedAt: '2026-12-25T01:02:03Z', memo: '自由な文' } });
  const lastUsed = (await s.one('select last_used_at::text as t from hoho.user_tokens where user_id = $1', [secret.id])).t;

  const viewer = await member();
  const third = await member();
  const replies = [];
  const watch = (r) => {
    replies.push(r);
    return r;
  };
  watch(await ask(secret, viewer));
  checkHome(watch(await viewer.home()));
  const ref = await refOf(viewer, secret);
  watch(await viewer.call('answer', { p_person: ref, p_accept: true }));
  const number = await makeClub(secret, { open: true });
  watch(await viewer.call('clubs'));
  watch(await viewer.call('club_find', { p_number: number }));
  watch(await viewer.call('club_join', { p_number: number }));
  await join(third, number);
  for (const p of [secret, viewer, third]) {
    await joinedAgo(p, 5);
    await walk(p, 1, p === secret ? 13_579 : 3000);
  }
  watch(await secret.call('thank', { p_person: await refOf(secret, viewer), p_kind: 'ureshii' }));
  watch(await secret.call('thank_club', { p_kind: 'otsukare' }));
  const seen = watch(await viewer.home());
  checkHome(seen);
  assert.equal(seen.friends.length, 1);
  assert.equal(seen.club.members.length, 2);
  assert.equal(seen.thanks.length, 2);
  assert.deepEqual(seen.friends[0], { id: ref, nickname: 'たろう', level: 12, look: { hat: 'hat-sakura', cloth: 'cloth-kon', tool: null } });
  watch(await viewer.call('thank', { p_person: ref, p_kind: 'arigatou' }));
  watch(await viewer.call('block', { p_person: ref, p_reason: 'other' }));
  checkHome(watch(await viewer.home()));
  watch(await viewer.call('remove', { p_person: ref }));
  watch(await viewer.call('unblock', { p_person: ref }));
  watch(await viewer.call('club_leave'));
  checkHome(watch(await viewer.home()));

  const text = JSON.stringify(replies);
  for (const bad of [
    'ひみつ', '太郎', '1939', '11-23', '"Q"', '163.5', '71.5', '7319', 'himitsu', 'xlarge', 'female', '987654321', '8642097', '7531', '5309', '13579',
    secret.id, secret.deviceId, secret.token, secret.number, viewer.id, third.id, '自由な文', '01:02:03',
  ]) {
    assert.ok(!text.includes(bad), `${bad} が 返事に 入っている`);
  }
  // 日時が 入るのは、ありがとうと 自分の 申しこみだけ（使った時刻は どこにも 出ない）
  const others = JSON.stringify(replies.map((r) => ({ ...r, thanks: null, outgoing: null })));
  assert.ok(!others.includes(lastUsed.slice(0, 10)), '日時が 入っている');
});

test('端末の中の 見本（socialDemo.ts）の 返事は、サーバーの 返事と 同じ 形', async () => {
  const [a, b, c] = [await member(), await member(), await member()];
  await befriend(a, b);
  await ask(c, a);
  await a.call('request', { p_number: codeFrom('00000000', 'friend') });
  await b.call('thank', { p_person: await refOf(b, a), p_kind: 'arigatou' });
  await join(a, await makeClub(b, { open: true }));

  let state = newDemo();
  const demo = (name, args = {}) => {
    const r = demoCall(state, name, args, { at: new Date(), totalSteps: 0 });
    state = r.state;
    return JSON.parse(JSON.stringify(r.reply));
  };
  demo('number', { p_action: 'create' });
  demo('request', { p_number: codeFrom('00000000', 'friend') });
  demo('club_join', { p_number: DEMO_CLUBS[0].number });
  /** 値を 種類に 置きかえた 形（一覧は はじめの 1件） */
  const shape = (v) => {
    if (Array.isArray(v)) return v.length > 0 ? [shape(v[0])] : [];
    if (v !== null && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, k === 'look' ? 'look' : shape(v[k])]));
    return typeof v;
  };
  const real = await a.home();
  assert.deepEqual(shape(demo('home')), shape({ ...real, blocked: [] }));
  // アプリ側で 読んでも 何も 捨てられない
  const { status, ...rest } = real;
  assert.equal(status, 'ok');
  assert.deepEqual(parseHome(real), rest);
  assert.deepEqual(shape(demo('clubs').clubs[0]), shape({ ...(await c.call('clubs')).clubs[0], hidden: 0 }));
  assert.deepEqual(shape(demo('club_find', { p_number: DEMO_CLUBS[0].number })), shape(await c.call('club_find', { p_number: real.club.number })));
  assert.deepEqual(shape(demo('number', { p_action: 'open' })), shape(await a.call('number', { p_action: 'open' })));
});

test('呼び名は 見えない文字を 取り 8文字まで、着がえは ものの id の 形だけ', async () => {
  const a = await member({ nickname: '09012345678に でんわして' });
  const b = await member();
  await a.call('home', { p_look: { hat: '<b>', cloth: 'hat-sakura', tool: `tool-${'a'.repeat(30)}` } });
  await ask(a, b);
  const [seen] = (await b.home()).incoming;
  assert.equal(seen.nickname, '09012345');
  assert.deepEqual(seen.look, { hat: null, cloth: null, tool: null });
  const clean = async (t) => (await s.one('select hoho.social_name($1) as n', [t])).n;
  assert.equal(await clean('\u202Eは\u200Bな\nこ\u2066'), 'はなこ');
  assert.equal(await clean('\u200B \u200F'), 'だれか');
  assert.equal(await clean('ハナ 子ー'), 'ハナ 子ー');
});

// ---------- ともだち番号と 申しこみ ----------

test('申しこみは、相手が 承知して はじめて つながる', async () => {
  const [a, b] = [await member(), await member()];
  assert.ok(codeOk(a.number, 'friend'));
  assert.equal((await a.call('number', { p_action: 'create' })).number, a.number, 'もう一度 作っても かわらない');
  assert.deepEqual(await ask(a, b), { status: 'ok' });
  let [ha, hb] = [await a.home(), await b.home()];
  assert.deepEqual([ha.friends, hb.friends, ha.incoming], [[], [], []]);
  assert.equal(ha.outgoing[0].number, b.number);
  assert.equal(hb.incoming.length, 1);
  // 承知する前は ありがとうも 送れない
  assert.equal((await b.call('thank', { p_person: hb.incoming[0].id, p_kind: 'arigatou' })).status, 'gone');

  assert.equal((await b.call('answer', { p_person: hb.incoming[0].id, p_accept: true })).status, 'ok');
  assert.equal((await b.call('answer', { p_person: hb.incoming[0].id, p_accept: true })).status, 'ok', '続けて 2回 押しても 同じ');
  [ha, hb] = [await a.home(), await b.home()];
  assert.deepEqual([ha.friends.length, hb.friends.length, ha.outgoing.length, hb.incoming.length], [1, 1, 0, 0]);
  assert.equal((await ask(a, b)).status, 'friend');
  assert.equal((await b.home()).incoming.length, 0);
});

test('番号を 作っていない人・自分の番号・打ちまちがい・会の番号は、相手を 探す前に ことわる', async () => {
  const [a, b] = [await person(), await member()];
  assert.equal((await ask(a, b)).status, 'setup');
  a.number = (await a.call('number', { p_action: 'create' })).number;
  assert.equal((await ask(a, a)).status, 'self');
  const typo = b.number.slice(0, 8) + ((Number(b.number[8]) + 1) % 10);
  for (const bad of [typo, '', '123', null, codeFrom('12345678', 'club'), `${b.number} `]) {
    assert.equal((await a.call('request', { p_number: bad })).status, 'invalid', String(bad));
  }
  assert.equal(await count("hoho.social_usage where user_id = $1 and kind = 'request'", [a.id]), 0, '打ちまちがいは 回数に 入らない');
  for (const bad of [null, '', 'delete']) assert.equal((await a.call('number', { p_action: bad })).status, 'invalid');
});

test('いない・受けない設定・受け取らない・ことわった・作りなおした番号・いっぱい は、とどいたときと 見分けが つかない', async () => {
  const none = { number: codeFrom('00000000', 'friend') };
  const ok = await member();
  const closed = await member();
  assert.equal((await closed.call('number', { p_action: 'close' })).accepts, false);
  const blocker = await member();
  const decliner = await member();
  const renewed = await member();
  const full = await member();
  for (let i = 0; i < SOCIAL_RULES.requestsWaitingMax; i++) await ask(await member(), full);

  const a = await member();
  // 先に a を 知っている 状態に しておく
  await ask(a, blocker);
  await blocker.call('block', { p_person: await refOf(blocker, a) });
  await ask(a, decliner);
  assert.equal((await decliner.call('answer', { p_person: await refOf(decliner, a), p_accept: false })).status, 'ok');
  const oldNumber = { number: renewed.number };
  assert.notEqual((await renewed.call('number', { p_action: 'renew' })).number, oldNumber.number);

  const cases = [ok, none, closed, blocker, decliner, oldNumber, full];
  const replies = [];
  for (const c of cases) replies.push(await ask(a, c));
  assert.deepEqual([...new Set(replies.map((r) => JSON.stringify(r)))], ['{"status":"ok"}']);
  const h = await a.home();
  assert.deepEqual(h.outgoing.map((o) => o.number).sort(), cases.map((c) => c.number).sort());
  assert.deepEqual([h.friends, h.incoming, h.blocked], [[], [], []]);

  // ほんとうに 届いたのは 1人だけ
  assert.equal((await ok.home()).incoming.length, 1);
  for (const p of [closed, blocker, decliner, renewed]) assert.equal((await p.home()).incoming.length, 0);
  assert.equal((await full.home()).incoming.length, SOCIAL_RULES.requestsWaitingMax);
});

test('申しこみは 1日の 回数で 止まる。当たりも はずれも 同じに 数え、止まったあとは どちらも 同じ 返事', async () => {
  const [hit, miss, target] = [await member(), await member(), await member()];
  for (let i = 0; i < SOCIAL_RULES.requestsPerDay; i++) {
    assert.equal((await ask(hit, target)).status, 'ok');
    assert.equal((await miss.call('request', { p_number: codeFrom(String(i).padStart(8, '0'), 'friend') })).status, 'ok');
  }
  for (const p of [hit, miss]) {
    assert.equal((await ask(p, target)).status, 'limit');
    assert.equal((await p.call('request', { p_number: codeFrom('99999999', 'friend') })).status, 'limit');
  }
  assert.equal((await target.home()).incoming.length, 1, '何度 送っても 1つだけ 見える');
  await newDay(hit);
  assert.equal((await ask(hit, target)).status, 'ok');
});

test('番号の 作りなおし：前の番号では 届かず、ともだちは そのまま。1日の 回数で 止まる', async () => {
  const [a, b, c] = [await member(), await member(), await member()];
  await befriend(a, b);
  const old = b.number;
  b.number = (await b.call('number', { p_action: 'renew' })).number;
  assert.ok(codeOk(b.number, 'friend') && b.number !== old);
  await c.call('request', { p_number: old });
  assert.equal((await b.home()).incoming.length, 0);
  await ask(c, b);
  assert.equal((await b.home()).incoming.length, 1);
  assert.equal((await a.home()).friends.length, 1);
  for (let i = 1; i < SOCIAL_RULES.renewPerDay; i++) assert.equal((await b.call('number', { p_action: 'renew' })).status, 'ok');
  assert.deepEqual(await b.call('number', { p_action: 'renew' }), { status: 'limit' });
  assert.equal((await b.call('number', { p_action: 'open' })).status, 'ok', '受ける・受けないは いつでも かえられる');
});

test('同時の 申しこみ：たがいに 申しこんだら、あとの人の 申しこみで つながり、申しこみは 残らない', async () => {
  const [a, b] = [await member(), await member()];
  assert.equal((await ask(a, b)).status, 'ok');
  assert.equal((await ask(b, a)).status, 'connected');
  for (const p of [a, b]) {
    const h = await p.home();
    assert.deepEqual([h.friends.length, h.incoming.length, h.outgoing.length], [1, 0, 0]);
  }
  assert.equal(await count('hoho.friend_links where owner_id = $1 or friend_id = $1', [a.id]), 2);

  // 同じ人が 続けて 送っても 1つ
  const [c, d] = [await member(), await member()];
  for (let i = 0; i < 3; i++) await ask(c, d);
  assert.equal(await count('hoho.friend_requests where from_id = $1', [c.id]), 1);
  assert.equal((await d.home()).incoming.length, 1);

  // PGlite は つなぎ口が 1つで ほんとうの 同時は 試せないので、2人の行を 決まった順に 押さえてから
  // 申しこみを 見ていることを、関数の 中身で 確かめる
  const lock = (await s.one("select pg_get_functiondef('hoho.social_pair_lock'::regproc) as d")).d;
  assert.match(lock, /order by s\.user_id for update/);
  for (const f of ['request', 'answer', 'remove', 'block', 'unblock']) {
    const body = (await s.one('select prosrc as d from pg_proc where proname = $1', [`hoho_social_${f}`])).d;
    const at = body.indexOf('hoho.social_pair_lock');
    assert.ok(at > 0, f);
    for (const later of ['hoho.friend_connect', 'hoho.friend_part', 'hoho.request_waiting', 'insert into hoho.friend_requests', 'delete from hoho.social_blocks']) {
      const i = body.indexOf(later);
      assert.ok(i === -1 || i > at, `${f} が ${later} の 前に 押さえていない`);
    }
  }
});

test('ことわる：相手には 残って見え、30日は もう一度 送られても 出ない。30日 すぎたら また 届く', async () => {
  const [a, b] = [await member(), await member()];
  await ask(a, b);
  const seen = await a.home();
  await b.call('answer', { p_person: await refOf(b, a), p_accept: false });
  assert.deepEqual(await a.home(), seen, 'ことわられたことは 画面に 出ない');
  await ask(a, b);
  assert.equal((await b.home()).incoming.length, 0);
  await s.db.query("update hoho.friend_requests set declined_at = now() - interval '31 days' where from_id = $1", [a.id]);
  await ask(a, b);
  assert.equal((await b.home()).incoming.length, 1);

  // ことわったあとでも、自分から 申しこめば 送れる
  const [c, d] = [await member(), await member()];
  await ask(c, d);
  await d.call('answer', { p_person: await refOf(d, c), p_accept: false });
  assert.equal((await ask(d, c)).status, 'ok');
  assert.equal((await c.call('answer', { p_person: await refOf(c, d), p_accept: true })).status, 'ok');
  assert.equal((await d.home()).friends.length, 1);
  assert.deepEqual([(await c.home()).outgoing, (await d.home()).incoming], [[], []]);
});

test('申しこみは 14日で 消える（送った側も 受けた側も）', async () => {
  const [a, b] = [await member(), await member()];
  await ask(a, b);
  const ref = await refOf(b, a);
  await s.db.query("update hoho.friend_requests set sent_at = now() - interval '15 days' where from_id = $1", [a.id]);
  assert.deepEqual([(await a.home()).outgoing, (await b.home()).incoming], [[], []]);
  assert.equal((await b.call('answer', { p_person: ref, p_accept: true })).status, 'gone');
});

test('ともだちは 50人まで。申しこむ側も 承知する側も こえない', async () => {
  const [a, b] = [await member(), await member()];
  await ask(b, a);
  const ref = await refOf(a, b);
  await s.db.query(
    `with u as (
       insert into hoho.app_users (id, name, name_key, birthday, nickname, gender, height_cm, weight_kg, daily_goal_steps, registered_at, profile_changed_at)
       select gen_random_uuid(), 'x', 'x', date '1950-01-01', 'x', 'unanswered', 150, 50, 5000, now(), now() from generate_series(1, 50) returning id)
     insert into hoho.friend_links (owner_id, friend_id) select $1, id from u`,
    [a.id],
  );
  assert.equal((await a.call('answer', { p_person: ref, p_accept: true })).status, 'full');
  assert.equal((await ask(a, b)).status, 'full');
  assert.equal(await count('hoho.friend_links where owner_id = $1', [a.id]), SOCIAL_RULES.friendsMax);
  assert.equal((await a.home()).incoming.length, 1, 'ことわったことには ならない');
});

// ---------- やめる・受け取らない ----------

/** 相手から 見える すがた（しるしは 同じ人なら かわらない） */
const view = async (viewer) => {
  const h = await viewer.home();
  return { friends: h.friends, incoming: h.incoming, outgoing: h.outgoing, blocked: h.blocked, thanks: h.thanks, club: h.club };
};

for (const [what, act] of [
  ['やめる', (me, ref) => me.call('remove', { p_person: ref })],
  ['受け取らない', (me, ref) => me.call('block', { p_person: ref })],
]) {
  test(`${what}：相手の 画面は 何も かわらず、そのあとの ようすも ありがとうも 届かない`, async () => {
    const [me, other] = [await member(), await member()];
    await befriend(me, other);
    const seen = await view(other);
    assert.equal((await act(me, await refOf(me, other))).status, 'ok');
    assert.deepEqual(await view(other), seen);
    assert.equal((await me.home()).friends.length, 0);

    // me が かわっても、other には その時の すがたの まま
    await s.db.query('update hoho.app_users set nickname = $2 where id = $1', [me.id, 'かわった']);
    await me.call('home', { p_look: { hat: 'hat-sakura' } });
    assert.deepEqual(await view(other), seen);

    // other からの ありがとうは、いつもと 同じ 返事で、届かない
    const live = await member();
    await befriend(other, live);
    const toMe = seen.friends[0].id;
    const toLive = (await other.home()).friends.find((f) => f.id !== toMe).id;
    assert.deepEqual(await other.call('thank', { p_person: toMe, p_kind: 'arigatou' }), { status: 'ok', left: 9 });
    assert.deepEqual(await other.call('thank', { p_person: toLive, p_kind: 'arigatou' }), { status: 'ok', left: 8 });
    assert.equal((await me.home()).thanks.length, 0);
    assert.equal((await live.home()).thanks.length, 1);

    // other が もう一度 申しこんでも、ともだちの ときと 同じ 返事
    assert.equal((await ask(other, me)).status, 'friend');
    assert.equal((await me.home()).incoming.length, what === 'やめる' ? 1 : 0);
  });
}

test('受け取らない：申しこみも ありがとうも 会の 中でも 出ない。やめても ともだちには もどらない', async () => {
  const [me, bad, third] = [await member(), await member(), await member()];
  await befriend(me, bad);
  const club = await makeClub(bad);
  await join(me, club);
  await join(third, club);
  await bad.call('thank', { p_person: await refOf(bad, me), p_kind: 'arigatou' });
  assert.equal((await me.home()).thanks.length, 1);
  const seenByBad = await view(bad);

  const ref = await refOf(me, bad);
  assert.deepEqual(await me.call('block', { p_person: ref }), { status: 'ok', reported: false });
  let h = await me.home();
  assert.deepEqual([h.friends.length, h.thanks.length, h.club.members.length, h.club.people, h.club.hidden], [0, 0, 1, 3, 1]);
  assert.deepEqual(h.blocked, [{ id: ref, nickname: await nameOf(bad) }]);
  assert.deepEqual(await view(bad), seenByBad, '会の 中でも 相手の 画面は かわらない');
  await s.db.query("update hoho.app_users set nickname = 'べつの名' where id = $1", [me.id]);
  assert.deepEqual(await view(bad), seenByBad);

  await bad.call('thank_club', { p_kind: 'otsukare' });
  assert.equal((await me.home()).thanks.length, 0);
  assert.equal((await third.home()).thanks.length, 1);
  assert.equal((await me.call('thank', { p_person: ref, p_kind: 'arigatou' })).status, 'gone');
  assert.equal((await ask(me, bad)).status, 'blocked', '自分が 受け取らない に した人だと 知らせる');
  await ask(bad, me);
  assert.equal((await me.home()).incoming.length, 0);

  assert.equal((await me.call('unblock', { p_person: ref })).status, 'ok');
  h = await me.home();
  assert.deepEqual([h.blocked.length, h.friends.length, h.incoming.length], [0, 0, 0]);
  assert.equal((await ask(bad, me)).status, 'friend');
  assert.equal((await me.home()).incoming.length, 1, 'もう一度 申しこまれたら 届く');
});

test('いやな 呼び名の人からの 申しこみは、その場で 受け取らない に して 運営者へ 知らせられる', async () => {
  const [me, rude] = [await member(), await member({ nickname: 'いやな名前' })];
  await ask(rude, me);
  const ref = await refOf(me, rude);
  assert.equal((await me.call('block', { p_person: ref, p_reason: '自由な 文章' })).status, 'invalid');
  assert.deepEqual(await me.call('block', { p_person: ref, p_reason: 'name' }), { status: 'ok', reported: true });
  await s.db.query("update hoho.app_users set nickname = 'ふつう' where id = $1", [rude.id]);
  const row = (await s.rows('select * from hoho.social_report_list()')).find((r) => r.person_id === rude.id);
  assert.deepEqual([row.reason, row.shown_name, row.now_nickname, Number(row.same_person)], ['name', 'いやな名前', 'ふつう', 1]);
  assert.equal((await me.home()).incoming.length, 0);
  assert.equal((await rude.home()).outgoing.length, 1, '相手には 分からない');

  // 運営者が 見おわったら 一覧から 消える
  await s.db.query('update hoho.social_reports set handled_at = now() where id = $1', [row.report_id]);
  assert.ok(!(await s.rows('select person_id from hoho.social_report_list()')).some((r) => r.person_id === rude.id));

  // 知らせの 回数が 上限でも、受け取らない は できる
  await s.db.query("update hoho.social_usage set used = $2 where user_id = $1 and kind = 'report'", [me.id, SOCIAL_RULES.reportsPerDay]);
  const another = await member();
  await ask(another, me);
  assert.deepEqual(await me.call('block', { p_person: await refOf(me, another), p_reason: 'often' }), { status: 'ok', reported: false });
  assert.equal((await me.home()).blocked.length, 2);
});

// ---------- ありがとう ----------

test('ありがとうは 決まった ことばだけ・1人に 1日3回・ぜんぶで 1日10回', async () => {
  const me = await member();
  const friends = [];
  for (let i = 0; i < 4; i++) {
    const f = await member();
    await befriend(me, f);
    friends.push({ f, ref: await refOf(me, f) });
  }
  const send = (i, kind = 'arigatou') => me.call('thank', { p_person: friends[i].ref, p_kind: kind });
  for (const bad of [null, '', 'こんにちは', 'ARIGATOU']) assert.equal((await send(0, bad)).status, 'invalid');
  for (let n = 1; n <= 3; n++) assert.deepEqual(await send(0), { status: 'ok', left: 10 - n });
  assert.equal((await send(0)).status, 'limit_person');
  for (const i of [1, 1, 1, 2, 2, 2]) assert.equal((await send(i)).status, 'ok');
  assert.equal((await me.home()).thanksLeft, 1);
  assert.deepEqual(await send(3), { status: 'ok', left: 0 });
  assert.equal((await send(3)).status, 'limit');
  assert.equal((await friends[0].f.home()).thanks.length, 3);
  assert.equal((await friends[3].f.home()).thanks.length, 1);
  await newDay(me);
  assert.equal((await send(0)).status, 'ok');
});

test('会の みんなへの ありがとうは 1日1回。ほかに だれも いなければ 送れない', async () => {
  const [a, b, c] = [await person(), await person(), await person()];
  assert.equal((await a.call('thank_club', { p_kind: 'arigatou' })).status, 'gone');
  const club = await makeClub(a);
  assert.equal((await a.call('thank_club', { p_kind: 'arigatou' })).status, 'gone');
  assert.equal((await a.home()).thanksClubLeft, 1, '送れなかったときは 回数を 使わない');
  await join(b, club);
  await join(c, club);
  assert.deepEqual(await a.call('thank_club', { p_kind: 'omedetou' }), { status: 'ok', left: 9 });
  assert.equal((await a.call('thank_club', { p_kind: 'omedetou' })).status, 'limit');
  for (const p of [b, c]) assert.deepEqual((await p.home()).thanks.map((t) => t.kind), ['omedetou']);
  assert.equal((await a.home()).thanks.length, 0);
  assert.equal((await b.call('thank_club', { p_kind: '' })).status, 'invalid');
  // ともだちでなくても、同じ会の人には 1人ずつ 送れる。ぬけたあとは 送れない
  const ref = await refOf(b, c);
  assert.equal((await b.call('thank', { p_person: ref, p_kind: 'yukkuri' })).status, 'ok');
  await c.call('club_leave');
  assert.equal((await b.call('thank', { p_person: ref, p_kind: 'yukkuri' })).status, 'gone');
});

test('とどいた ありがとうは 新しい順に 30件まで。90日 すぎたものは 消える', async () => {
  const [a, b] = [await member(), await member()];
  await befriend(a, b);
  await s.db.query(
    "insert into hoho.thanks (from_id, to_id, kind, card, sent_at) select $1::uuid, $2::uuid, 'arigatou', hoho.social_card($1::uuid), now() - make_interval(days => n) from generate_series(60, 100) n",
    [a.id, b.id],
  );
  await a.call('thank', { p_person: await refOf(a, b), p_kind: 'ureshii' });
  const { thanks } = await b.home();
  assert.equal(thanks.length, SOCIAL_RULES.thanksShow);
  assert.equal(thanks[0].kind, 'ureshii');
  const times = thanks.map((t) => Date.parse(t.at));
  assert.deepEqual(times, [...times].sort((x, y) => y - x));
  assert.equal(await count("hoho.thanks where to_id = $1 and sent_at < now() - interval '90 days'", [b.id]), 0);
});

// ---------- いっしょに歩く会 ----------

test('会に 入るのは 本人が 選んだあとだけ。1人 1つまで。番号は 打ちまちがいと「ない」を 分けて 知らせる', async () => {
  const [a, b] = [await person(), await person()];
  assert.equal((await a.home()).club, null);
  const club = await makeClub(a, { name: 'momiji', goal: 150_000 });
  const found = await b.call('club_find', { p_number: club });
  assert.deepEqual(found, { status: 'ok', club: { number: club, name: 'momiji', people: 1, goal: 150_000, hidden: 0 } });
  assert.equal((await b.home()).club, null, '見ただけでは 入らない');
  assert.equal(await count('hoho.club_members where user_id = $1', [b.id]), 0);
  assert.equal((await b.call('club_find', { p_number: codeFrom('00000000', 'club') })).status, 'none');
  for (const bad of ['', null, codeFrom('00000000', 'friend')]) {
    assert.equal((await b.call('club_find', { p_number: bad })).status, 'invalid');
    assert.equal((await join(b, bad)).status, 'invalid');
  }
  assert.equal((await join(b, codeFrom('00000000', 'club'))).status, 'none');
  assert.equal((await join(b, club)).status, 'ok');
  assert.equal((await join(b, club)).status, 'already');
  assert.equal((await b.call('club_create', { p_name: 'sakura', p_goal: 50_000, p_open: true })).status, 'already');
  const h = await b.home();
  assert.deepEqual([h.club.people, h.club.members.length, h.club.open], [2, 1, false]);
  for (const bad of [{ p_name: '自由な名前' }, { p_goal: 1 }, { p_open: null }, { p_name: null }, { p_goal: null }]) {
    const c = await person();
    assert.equal((await c.call('club_create', { p_name: 'sakura', p_goal: 50_000, p_open: true, ...bad })).status, 'invalid');
  }
});

test('会を 探す・入る・作る 回数にも 上限がある', async () => {
  const p = await person();
  const none = codeFrom('00000000', 'club');
  for (const [name, max] of [['club_find', SOCIAL_RULES.clubLookupPerDay], ['club_join', SOCIAL_RULES.clubJoinPerDay]]) {
    for (let i = 0; i < max; i++) assert.equal((await p.call(name, { p_number: none })).status, 'none');
    assert.equal((await p.call(name, { p_number: none })).status, 'limit');
  }
  for (let i = 0; i < SOCIAL_RULES.clubCreatePerDay; i++) {
    await makeClub(p);
    await p.call('club_leave');
  }
  assert.equal((await p.call('club_create', { p_name: 'sakura', p_goal: 50_000, p_open: false })).status, 'limit');
});

test('会は 20人まで。21人目は full で、表の 決まりだけでも こえられない', async () => {
  const first = await person();
  const club = await makeClub(first, { open: true });
  const all = [first];
  while (all.length < SOCIAL_RULES.clubPeopleMax) {
    const p = await person();
    assert.equal((await join(p, club)).status, 'ok');
    all.push(p);
  }
  const extra = await person();
  assert.equal((await join(extra, club)).status, 'full');
  assert.equal((await extra.call('club_find', { p_number: club })).status, 'full');
  assert.ok(!(await extra.call('clubs')).clubs.some((c) => c.number === club), 'いっぱいの 会は 一覧に 出さない');
  assert.equal((await first.home()).club.people, 20);

  // ほんとうに 同時に 2人が 入ろうとしても、席の 番号が 重なる・21番になる ので 表が 受けつけない
  const id = (await s.one('select id from hoho.clubs where code = $1', [club])).id;
  const sit = (seat) => s.db.query('insert into hoho.club_members (user_id, club_id, seat, joined_on) values ($1, $2, $3, hoho.tokyo_today())', [extra.id, id, seat]);
  await assert.rejects(sit(21), /club_members_seat_max/);
  await assert.rejects(sit(0), /club_members_seat_max/);
  await assert.rejects(sit(7), /club_members_seat_once/);

  // 1人 ぬけたら、空いた 席に 入れる
  await all[6].call('club_leave');
  assert.equal((await join(extra, club)).status, 'ok');
  assert.equal((await s.one('select seat from hoho.club_members where user_id = $1', [extra.id])).seat, 7);
  const [x, y] = [await person(), await person()];
  await all[3].call('club_leave');
  assert.deepEqual([(await join(x, club)).status, (await join(y, club)).status], ['ok', 'full']);
  assert.equal(await count('hoho.club_members where club_id = $1', [id]), 20);
});

test('歩数を 数えるのは 入った 次の日から きのうまで。2人では 合計を 出さず、3人 そろったら まとめて 足す', async () => {
  const [a, b, c] = [await person(), await person(), await person()];
  const club = await makeClub(a);
  await join(b, club);
  for (const p of [a, b]) await joinedAgo(p, 3);
  await walk(a, 4, 90_000); // 入る前
  await walk(a, 3, 80_000); // 入った日
  await walk(a, 2, 7000);
  await walk(b, 1, 6000);
  await walk(b, 0, 70_000); // きょう
  let h = await a.home();
  assert.deepEqual([h.club.people, h.club.steps, h.club.made], [2, 0, 0], '2人の ときは 0の まま');
  assert.equal(Number((await s.one('select total_steps from hoho.clubs where code = $1', [club])).total_steps), 0);

  // 3人目が 入っただけでは まだ 出ない（歩いた人が 2人だけ）
  await join(c, club);
  assert.equal((await a.home()).club.steps, 0);
  await joinedAgo(c, 2);
  await walk(c, 1, 5400);
  // 7,000 + 6,000 + 5,400 = 18,400 → 1,000歩ごとに まるめる
  for (const p of [a, b, c]) {
    h = await p.home();
    assert.deepEqual([h.club.steps, h.club.made], [18_000, 0]);
  }

  // 1人だけ ふえても 足さない（その人の 歩数が 分かってしまう）。2人でも 足さない
  await walk(a, 1, 9000);
  assert.equal((await b.home()).club.steps, 18_000);
  await walk(b, 2, 9000);
  assert.equal((await b.home()).club.steps, 18_000);
  await walk(c, 1, 14_400); // おくれて 届いて 9,000 ふえた
  // 18,400 + 9,000 × 3 = 45,400
  assert.equal((await b.home()).club.steps, 45_000);
  // 何度 見ても 二重に 足さない。へった 記録で へらない
  await walk(c, 1, 100);
  for (let i = 0; i < 3; i++) assert.equal((await b.home()).club.steps, 45_000);

  // 目標に 届いたら 1つ できて、あまりは 次に 回る
  for (const p of [a, b, c]) await walk(p, 1, 20_000);
  h = await c.home();
  // a 9,000→20,000（+11,000）、b 6,000→20,000（+14,000）、c 14,400→20,000（+5,600）：45,400 + 30,600 = 76,000
  assert.deepEqual([h.club.made, h.club.steps], [1, 26_000]);
});

test('2台の 端末の 歩数は 足し合わせて 数える', async () => {
  const all = [await person(), await person(), await person()];
  const club = await makeClub(all[0]);
  await join(all[1], club);
  await join(all[2], club);
  for (const p of all) {
    await joinedAgo(p, 2);
    await walk(p, 1, 1000);
  }
  await walk(all[0], 1, 4000, randomUUID());
  assert.equal((await all[1].home()).club.steps, 7000);
});

test('ぬける：きのうまでの分は 残り、合計は へらない。2人に なったあとも 1人の 歩数は 分からない', async () => {
  const [a, b, c] = [await person(), await person(), await person()];
  const club = await makeClub(a);
  await join(b, club);
  await join(c, club);
  for (const p of [a, b, c]) {
    await joinedAgo(p, 5);
    await walk(p, 4, 10_000);
  }
  assert.equal((await a.home()).club.steps, 30_000);

  // c は 歩いてから ぬける。まだ 足していない分は、ほかの 2人が 歩いたときに いっしょに 足される
  await walk(c, 3, 4000);
  assert.equal((await c.call('club_leave')).status, 'ok');
  assert.equal((await c.home()).club, null);
  let h = await a.home();
  assert.deepEqual([h.club.people, h.club.steps], [2, 30_000]);
  await walk(a, 2, 1000);
  assert.equal((await b.home()).club.steps, 30_000);
  await walk(b, 2, 2000);
  assert.equal((await b.home()).club.steps, 37_000);
  // そのあと 2人だけで 歩いても ふえない
  await walk(a, 1, 8000);
  await walk(b, 1, 8000);
  assert.equal((await b.home()).club.steps, 37_000);
  // ぬけたあとの 歩数は 数えない
  await walk(c, 1, 50_000);
  h = await a.home();
  assert.equal(h.club.steps, 37_000);
  assert.equal((await c.call('club_leave')).status, 'ok', '入っていなくても こわれない');
});

test('作った人が ぬけても 会は つづき、さいごの 1人が ぬけたら 会は 消える', async () => {
  const [maker, b] = [await person(), await person()];
  const club = await makeClub(maker);
  await join(b, club);
  await maker.call('club_leave');
  const h = await b.home();
  assert.deepEqual([h.club.number, h.club.people], [club, 1]);
  assert.equal((await join(maker, club)).status, 'ok', '番号で また 入れる');
  await maker.call('club_leave');
  await b.call('club_leave');
  assert.equal(await count('hoho.clubs where code = $1', [club]), 0);
  assert.equal((await maker.call('club_find', { p_number: club })).status, 'none');
});

test('だれでも 入れる会の 一覧：番号だけの 会は 出さず、3人に なっていない会を 先に 10件まで', async () => {
  const keep = s;
  s = await openDb();
  try {
    const viewer = await person();
    const closed = await makeClub(await person(), { open: false });
    const big = await makeClub(await person(), { open: true, name: 'hotaru' });
    for (let i = 0; i < 2; i++) await join(await person(), big);
    const small = [];
    for (let i = 0; i < 3; i++) small.push(await makeClub(await person(), { open: true }));
    let { clubs } = await viewer.call('clubs');
    assert.deepEqual(clubs.map((c) => c.number), [...small.reverse(), big]);
    assert.ok(!clubs.some((c) => c.number === closed));
    assert.deepEqual(clubs.at(-1), { number: big, name: 'hotaru', people: 3, goal: 50_000 });
    for (let i = 0; i < 9; i++) await makeClub(await person(), { open: true });
    ({ clubs } = await viewer.call('clubs'));
    assert.equal(clubs.length, SOCIAL_RULES.clubListMax);
  } finally {
    await s.close();
    s = keep;
  }
});

test('会に 入る前に、受け取らない人が いることを 本人だけに 知らせる', async () => {
  const [me, bad] = [await member(), await member()];
  await ask(bad, me);
  await me.call('block', { p_person: await refOf(me, bad) });
  const club = await makeClub(bad);
  assert.equal((await me.call('club_find', { p_number: club })).club.hidden, 1);
  assert.equal((await (await person()).call('club_find', { p_number: club })).club.hidden, 0);
});

// ---------- 片づけと 流しなおし ----------

test('利用者を 消したら、その人の 記録は 一覧・会・ありがとうから すべて 消える', async () => {
  const [a, b] = [await member(), await member()];
  await befriend(a, b);
  const club = await makeClub(b);
  await join(a, club);
  await a.call('thank', { p_person: await refOf(a, b), p_kind: 'arigatou' });
  assert.equal((await b.home()).thanks.length, 1);
  await s.db.query('delete from hoho.app_users where id = $1', [a.id]);
  const h = await b.home();
  assert.deepEqual([h.friends, h.thanks, h.club.members, h.club.people], [[], [], [], 1]);
});

test('マイグレーションを もう一度 流しても、ともだち・会・番号は そのまま', async () => {
  const [a, b] = [await member(), await member()];
  await befriend(a, b);
  await makeClub(a);
  const seen = await a.home();
  await s.db.exec(migrationSql(FILE));
  assert.deepEqual(await a.home(), seen);
});

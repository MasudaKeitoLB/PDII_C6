// 運営者の 登録と 特典の 交換の テスト（20261226110000_hoho_content.sql。npm run test:sql）

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { checkContent } from '../../src/lib/content.ts';
import { CLAIM_DAYS } from '../../src/lib/quests.ts';
import { migrationSql, openDb } from './harness.mjs';

const FILE = '20261226110000_hoho_content.sql';
const PW = 'mihon-no-aikotoba-1';
const ACCOUNTS = { operator: 'op-test', staff: 'staff-test', careManager: 'cm-test' };

let s;
const tokens = {};

before(async () => {
  s = await openDb();
  await s.db.query('select hoho.upsert_operator_account($1, $2, $3)', [ACCOUNTS.operator, PW, '見本 運営者']);
  for (const role of ['staff', 'careManager']) {
    await s.db.query('select hoho.upsert_admin_account($1, $2, $3, $4, $5, $6)', [ACCOUNTS[role], PW, '見本 スタッフ', role, '見本の 施設', 'temari']);
  }
  for (const role of Object.keys(ACCOUNTS)) tokens[role] = (await s.rpc('hoho_admin_login', { p_id: ACCOUNTS[role], p_password: PW })).token;
});
after(() => s.close());
beforeEach(() => s.db.exec('delete from hoho.coupon_redemptions; delete from hoho.contents;'));

const day = (offset) => new Date(Date.now() + 9 * 3600_000 + offset * 86400_000).toISOString().slice(0, 10);
const COUPON = { title: 'お茶 1ぱい', text: 'お店で 休んで いけます。', shop: '見本の 喫茶店', mark: 'tea', how: 'お会計の 前に 見せます', cost: 100, stock: 2, startsOn: null, endsOn: null, sample: true };
const AD = { title: '冬の 花', text: '玄関に 1本 いかがですか。', shop: '見本の 花屋', mark: 'flower', url: 'https://example.com/hana', startsOn: null, endsOn: null, sample: true };
const QUEST = { title: '梅の 道', text: 'つぼみを さがしましょう。', goal: 'steps', count: 7000, points: 30, item: null, startsOn: day(-1), endsOn: day(5), sample: true };

const save = (kind, body, { id = randomUUID(), rev = 0, as = 'operator' } = {}) =>
  s.rpc('hoho_content_admin_save', { p_token: tokens[as], p_id: id, p_kind: kind, p_body: body, p_rev: rev });
const publish = (id, rev, as = 'operator') => s.rpc('hoho_content_admin_publish', { p_token: tokens[as], p_id: id, p_rev: rev });
const stop = (id, as = 'operator') => s.rpc('hoho_content_admin_stop', { p_token: tokens[as], p_id: id });
const live = (user) => s.rpc('hoho_content_live', { p_token: user.token });
const redeem = (user, id, cost = 100) => s.rpc('hoho_coupon_redeem', { p_token: user.token, p_coupon: id, p_cost: cost });
const use = (user, id) => s.rpc('hoho_coupon_use', { p_token: user.token, p_coupon: id });

/** 公開ずみの ものを 1つ 作って id を 返す */
async function put(kind, body) {
  const saved = await save(kind, body);
  assert.equal(saved.status, 'ok');
  assert.equal((await publish(saved.item.id, 1)).status, 'ok');
  return saved.item.id;
}
/** 敵を たおして ためた ポイントを 持った 利用者 */
async function walker(points) {
  const user = await s.register();
  assert.equal(user.reply.status, 'ok');
  await s.db.query(
    `insert into hoho.game_records (user_id, seed, total_steps, lap, pos, level, exp, points, updated_at)
     values ($1, 1, 0, 1, 0, 1, 0, $2, now())`,
    [user.id, points],
  );
  return user;
}

test('もう一度 流しても こわれず、登録した ものも のこる', async () => {
  const id = await put('coupon', COUPON);
  await s.db.exec(migrationSql(FILE));
  const user = await walker(100);
  assert.equal((await redeem(user, id)).status, 'ok');
});

// ---------- 役割 ----------

test('登録・公開・止める・一覧が できるのは 運営者だけ', async () => {
  const id = await put('coupon', COUPON);
  for (const as of ['staff', 'careManager']) {
    assert.deepEqual(await s.rpc('hoho_content_admin_list', { p_token: tokens[as] }), { status: 'forbidden' });
    assert.deepEqual(await save('ad', AD, { as }), { status: 'forbidden' });
    assert.deepEqual(await publish(id, 1, as), { status: 'forbidden' });
    assert.deepEqual(await stop(id, as), { status: 'forbidden' });
  }
  const user = await walker(0);
  for (const token of [null, '', 'x', '0'.repeat(64), user.token]) {
    assert.deepEqual(await s.rpc('hoho_content_admin_list', { p_token: token }), { status: 'invalid_token' });
    assert.equal((await s.rpc('hoho_content_admin_save', { p_token: token, p_id: randomUUID(), p_kind: 'ad', p_body: AD, p_rev: 0 })).status, 'invalid_token');
  }
  assert.equal((await s.one('select count(*)::int as n from hoho.contents')).n, 1);
});

test('運営者は 利用者の 記録を 見られない・変えられない', async () => {
  const user = await s.register({}, { p_shares: { facility: { agreed: true, changedAt: new Date().toISOString() }, careManager: { agreed: true, changedAt: new Date().toISOString() } } });
  const list = await s.rpc('hoho_admin_list_users', { p_token: tokens.operator });
  assert.deepEqual(list.users ?? [], []);
  assert.equal((await s.rpc('hoho_admin_get_user', { p_token: tokens.operator, p_user_id: user.id })).status, 'forbidden');
  assert.equal((await s.rpc('hoho_admin_set_goal', { p_token: tokens.operator, p_user_id: user.id, p_goal: 3000 })).status, 'forbidden');
});

test('運営者の アカウント：短い パスワードと、ほかの 役割の ID は ことわる。止めると 使えない', async () => {
  const make = (id, pw, active = true) => s.db.query('select hoho.upsert_operator_account($1, $2, $3, $4)', [id, pw, '見本', active]);
  await assert.rejects(make('op-2', 'mijikai'));
  await assert.rejects(make(ACCOUNTS.staff, PW));
  await make('op-2', PW);
  const { token, account } = await s.rpc('hoho_admin_login', { p_id: 'op-2', p_password: PW });
  assert.equal(account.role, 'operator');
  await make('op-2', PW, false);
  assert.deepEqual(await s.rpc('hoho_content_admin_list', { p_token: token }), { status: 'invalid_token' });
});

// ---------- 下書き → 公開 ----------

test('下書き・公開前・止めたもの・期間の 外の ものは 利用者に わたらない', async () => {
  const user = await walker(0);
  await save('ad', { ...AD, title: '下書きの 広告' });
  await put('ad', { ...AD, title: 'まだ 先の 広告', startsOn: day(1) });
  const stopped = await put('ad', { ...AD, title: '止めた 広告' });
  assert.equal((await stop(stopped)).status, 'ok');
  // 公開した あとに 期間が おわった もの
  const over = await put('ad', { ...AD, title: 'おわった 広告' });
  await s.db.query(`update hoho.contents set live = live || jsonb_build_object('endsOn', $2::text) where id = $1`, [over, day(-1)]);
  await put('ad', { ...AD, title: '出ている 広告', startsOn: day(0), endsOn: day(0) });

  const reply = await live(user);
  assert.deepEqual(reply.contents.map((c) => c.body.title), ['出ている 広告']);
  assert.doesNotMatch(JSON.stringify(reply), /下書き|まだ 先|止めた|おわった/);
});

test('おわった おだいは、ごほうびを 受け取れる 90日の 間だけ わたす（止めた ものは わたさない）', async () => {
  const user = await walker(0);
  const ended = async (title, daysAgo) => {
    const id = await put('quest', { ...QUEST, title });
    await s.db.query(`update hoho.contents set live = live || jsonb_build_object('startsOn', $2::text, 'endsOn', $3::text) where id = $1`, [id, day(-daysAgo - 5), day(-daysAgo)]);
    return id;
  };
  await ended('きのう おわった おだい', 1);
  await ended('90日前の おだい', CLAIM_DAYS);
  await ended('91日前の おだい', CLAIM_DAYS + 1);
  await stop(await ended('止めた おだい', 1));
  await put('quest', { ...QUEST, title: '先の おだい', startsOn: day(1) });
  assert.deepEqual((await live(user)).contents.map((c) => c.body.title), ['きのう おわった おだい', '90日前の おだい']);
});

test('公開中の ものを 直しても、もう一度 公開するまで 利用者には 前の 中身が 出る', async () => {
  const user = await walker(0);
  const id = await put('ad', AD);
  const saved = await save('ad', { ...AD, title: '直した 題' }, { id, rev: 1 });
  assert.equal(saved.item.rev, 2);
  assert.equal((await live(user)).contents[0].body.title, AD.title);
  // 確かめた 番号と ちがう ものは 公開しない
  assert.equal((await publish(id, 1)).status, 'changed');
  assert.equal((await publish(id, 2)).status, 'ok');
  assert.equal((await live(user)).contents[0].body.title, '直した 題');
});

test('先に ほかの人が 直していたら 上書きしない。同じ 中身の 送りなおしは うけつける', async () => {
  const id = randomUUID();
  assert.equal((await save('ad', AD, { id })).status, 'ok');
  assert.equal((await save('ad', AD, { id })).item.rev, 1);
  const edit = { ...AD, title: '1人目' };
  assert.equal((await save('ad', edit, { id, rev: 1 })).item.rev, 2);
  assert.equal((await save('ad', edit, { id, rev: 1 })).item.rev, 2);
  assert.equal((await save('ad', { ...AD, title: '2人目' }, { id, rev: 1 })).status, 'changed');
  assert.equal((await save('coupon', COUPON, { id, rev: 2 })).status, 'changed');
});

test('おわった 日の ものは 公開できない。公開していない ものは 止められない', async () => {
  const old = await save('ad', { ...AD, startsOn: day(-9), endsOn: day(-1) });
  assert.equal((await publish(old.item.id, 1)).status, 'over');
  assert.equal((await stop(old.item.id)).status, 'changed');
});

// ---------- 入力の 確かめ ----------

test('入力の 上限：長すぎる・足りない・決まりに ない ものは 残さない', async () => {
  const bad = [
    ['ad', { ...AD, title: '' }],
    ['ad', { ...AD, title: ' 　' }],
    ['ad', { ...AD, title: 'あ'.repeat(31) }],
    ['ad', { ...AD, title: '2行の\n題' }],
    ['ad', { ...AD, title: '向きを\u202e変える' }],
    ['ad', { ...AD, title: 123 }],
    ['ad', { ...AD, text: 'あ'.repeat(121) }],
    ['ad', { ...AD, shop: 'あ'.repeat(21) }],
    ['ad', { ...AD, mark: 'dragon' }],
    ['ad', { ...AD, sample: 'yes' }],
    ['ad', { ...AD, startsOn: '2026-02-30' }],
    ['ad', { ...AD, startsOn: day(2), endsOn: day(1) }],
    ['ad', { ...AD, title: undefined }],
    ['ad', { ...AD, extra: 'あ'.repeat(200000) }],
    ['coupon', { ...COUPON, cost: 0 }],
    ['coupon', { ...COUPON, cost: -5 }],
    ['coupon', { ...COUPON, cost: 1.5 }],
    ['coupon', { ...COUPON, cost: '100' }],
    ['coupon', { ...COUPON, cost: 100001 }],
    ['coupon', { ...COUPON, stock: 0 }],
    ['coupon', { ...COUPON, how: 'あ'.repeat(61) }],
    ['quest', { ...QUEST, startsOn: null }],
    ['quest', { ...QUEST, count: 50 }],
    ['quest', { ...QUEST, goal: 'race' }],
    ['quest', { ...QUEST, goal: 'days', count: 8 }],
    ['quest', { ...QUEST, points: 301 }],
    ['quest', { ...QUEST, points: 0 }],
    ['quest', { ...QUEST, item: '<b>' }],
    ['news', AD],
    ['ad', [AD]],
  ];
  for (const [kind, body] of bad) {
    const name = `${kind} ${JSON.stringify(body).slice(0, 160)}`;
    assert.equal((await save(kind, body)).status, 'invalid', name);
    // 画面側の 確かめ方も 同じ 答えに なる（余分な 項目が 大きい ときだけは、画面側は 捨てて 通す）
    if (kind !== 'news' && !('extra' in body)) assert.equal(checkContent(kind, body).ok, false, `画面側：${name}`);
  }
  const ok = [
    ['ad', { ...AD, title: 'あ'.repeat(30), text: `${'あ'.repeat(59)}\n${'い'.repeat(60)}`, url: null }],
    ['coupon', { ...COUPON, stock: null, how: '' }],
    ['quest', { ...QUEST, goal: 'days', count: 7, points: 0, item: 'hat-sakura' }],
  ];
  for (const [kind, body] of ok) {
    const reply = await save(kind, body);
    assert.equal(reply.status, 'ok', kind);
    assert.deepEqual(checkContent(kind, body), { ok: true, body: reply.item.draft }, `画面側：${kind}`);
  }
});

test('決まった 項目だけを 残す（余分な 項目は 捨てる）', async () => {
  const saved = await save('ad', { ...AD, title: '  冬の 花　', html: '<script>alert(1)</script>' });
  assert.deepEqual(saved.item.draft, AD);
});

test('リンクは https だけ', async () => {
  const bad = [
    'javascript:alert(1)', 'JavaScript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,<b>', 'http://example.com', '//example.com', 'ftp://example.com',
    'https://', 'https://localhost', 'https://192.168.0.1/', 'https://user:pw@example.com/', 'https://example.com@evil.example/', 'https://example.com\\@evil.example',
    'https://exa mple.com', 'https://example.com/"onclick="x', 'https://example.com/<b>', 'https://例え.jp/', 'https://-a.com', ' https://example.com/\u200b', `https://example.com/${'a'.repeat(300)}`,
  ];
  for (const url of bad) {
    assert.equal((await save('ad', { ...AD, url })).status, 'invalid', url);
    assert.equal(checkContent('ad', { ...AD, url }).ok, false, `画面側：${url}`);
  }
  for (const url of ['https://example.com', 'https://www.example.co.jp/a/b?x=1&y=%E3%81%82#z', 'https://example.com:8443/']) {
    assert.equal((await save('ad', { ...AD, url })).item?.draft.url, url);
  }
});

// ---------- 特典の 交換 ----------

test('交換：足りないと できない。足りれば 1回だけ。2度 押しても 二重に ならない', async () => {
  const id = await put('coupon', COUPON);
  const poor = await walker(99);
  assert.deepEqual(await redeem(poor, id), { status: 'short' });

  const user = await walker(150);
  const first = await redeem(user, id);
  assert.equal(first.status, 'ok');
  assert.match(first.redemption.code, /^\d{4}$/);
  assert.equal(first.redemption.usedAt, null);
  assert.deepEqual(await redeem(user, id), first);
  assert.equal((await s.one('select redeemed_count as n from hoho.contents where id = $1', [id])).n, 1);
  assert.equal((await s.one('select hoho.coupon_points($1)::int as n', [user.id])).n, 50);

  // 残りの 50ポイントでは 次の 特典に 足りない
  const second = await put('coupon', { ...COUPON, title: '花 1本' });
  assert.equal((await redeem(user, second)).status, 'short');
});

test('数に 限りが ある 特典：最後の 1つの あとは「おわりました」。数を こえない', async () => {
  const id = await put('coupon', COUPON);
  const users = [];
  for (let i = 0; i < 5; i++) users.push(await walker(100));
  const replies = await Promise.all(users.map((u) => redeem(u, id)));
  assert.equal(replies.filter((r) => r.status === 'ok').length, 2);
  assert.equal(replies.filter((r) => r.status === 'sold_out').length, 3);
  assert.equal((await s.one('select count(*)::int as n from hoho.coupon_redemptions where coupon_id = $1', [id])).n, 2);
  // 交換できなかった人の ポイントは へらない
  const lost = users[replies.findIndex((r) => r.status === 'sold_out')];
  assert.equal((await s.one('select hoho.coupon_points($1)::int as n', [lost.id])).n, 100);
  const card = (await live(lost)).contents[0];
  assert.equal(card.soldOut, true);
  assert.equal('stock' in card.body, false);
});

test('数の 上限は 表の 制約でも 守る。1人 1回は 主キーで 守る', async () => {
  const id = await put('coupon', { ...COUPON, stock: 1 });
  const user = await walker(300);
  await redeem(user, id);
  await assert.rejects(s.db.query('update hoho.contents set redeemed_count = redeemed_count + 1 where id = $1', [id]), /contents_stock_kept/);
  await assert.rejects(s.db.query(`insert into hoho.coupon_redemptions (coupon_id, user_id, code, cost, body) values ($1, $2, '0000', 100, '{}')`, [id, user.id]), /coupon_redemptions_pkey/);
});

test('同時の 交換：利用者の 行を 押さえてから、数の 残りを 確かめる 更新で 数える（関数の 中身を 確かめる）', async () => {
  // PGlite は つなぎが 1本なので、本当の 同時は 試せない。守りの 要に なる 文が 残っていることを 見る
  const { src } = await s.one(`select prosrc as src from pg_proc where proname = 'hoho_coupon_redeem'`);
  const lock = src.indexOf('from hoho.app_users u where u.id = v_user for update');
  const check = src.indexOf('hoho.coupon_points(v_user)');
  const count = src.search(/update hoho\.contents[\s\S]*c\.redeemed_count < c\.stock/);
  assert.ok(lock > 0 && lock < check && check < count);
});

test('画面で 見た ポイントと ちがうとき・止めたとき・期間の 外・広告の id では 交換しない', async () => {
  const user = await walker(1000);
  const id = await put('coupon', COUPON);
  assert.equal((await redeem(user, id, 1)).status, 'changed');
  assert.equal((await redeem(user, id, null)).status, 'invalid');
  await stop(id);
  assert.equal((await redeem(user, id)).status, 'gone');
  assert.equal((await redeem(user, await put('coupon', { ...COUPON, startsOn: day(1) }))).status, 'gone');
  assert.equal((await redeem(user, await put('ad', AD))).status, 'gone');
  assert.equal((await redeem(user, (await save('coupon', COUPON)).item.id)).status, 'gone');
  assert.equal((await s.one('select count(*)::int as n from hoho.coupon_redemptions')).n, 0);
});

test('使う：1回だけ「使いました」に なり、2回目は はじめの 日時が 返る。人の 特典は 使えない', async () => {
  const id = await put('coupon', COUPON);
  const [user, other] = [await walker(100), await walker(100)];
  await redeem(user, id);
  assert.equal((await use(other, id)).status, 'gone');
  const first = await use(user, id);
  assert.equal(first.status, 'ok');
  assert.ok(first.redemption.usedAt);
  assert.deepEqual(await use(user, id), { status: 'used', redemption: first.redemption });
  assert.deepEqual((await live(user)).mine, [first.redemption]);
  assert.deepEqual((await live(other)).mine, []);
});

test('交換した あとに 運営者が 直しても・止めても、交換した人の 特典は 変わらない。使える日を すぎたら 使えない', async () => {
  const id = await put('coupon', { ...COUPON, endsOn: day(3) });
  const [user, late] = [await walker(100), await walker(100)];
  await redeem(user, id);
  await redeem(late, id);
  await save('coupon', { ...COUPON, title: '別の もの', endsOn: day(3) }, { id, rev: 1 });
  await publish(id, 2);
  await stop(id);
  const [mine] = (await live(user)).mine;
  assert.equal(mine.body.title, COUPON.title);
  assert.equal((await use(user, id)).status, 'ok');
  await s.db.query(`update hoho.coupon_redemptions set body = body || jsonb_build_object('endsOn', $2::text) where user_id = $1`, [late.id, day(-1)]);
  assert.equal((await use(late, id)).status, 'expired');
});

test('数を へらして 公開しなおしても、もう 交換された 数より 少なくは ならない', async () => {
  const id = await put('coupon', { ...COUPON, stock: 5 });
  for (let i = 0; i < 3; i++) await redeem(await walker(100), id);
  await save('coupon', { ...COUPON, stock: 1 }, { id, rev: 1 });
  assert.equal((await publish(id, 2)).status, 'ok');
  assert.equal((await redeem(await walker(100), id)).status, 'sold_out');
  const [item] = (await s.rpc('hoho_content_admin_list', { p_token: tokens.operator })).items;
  assert.deepEqual([item.redeemed, item.used], [3, 0]);
});

test('運営者の 一覧に、交換した人が だれかは 出ない', async () => {
  const id = await put('coupon', COUPON);
  const user = await walker(100);
  const { redemption } = await redeem(user, id);
  const text = JSON.stringify(await s.rpc('hoho_content_admin_list', { p_token: tokens.operator }));
  assert.doesNotMatch(text, new RegExp(`${user.id}|山田|"code"`));
  assert.ok(redemption.code);
});

// 見本の データで 動く 広告・特典・登録の テスト（npm test）。サーバーの SQL と 同じ 返事に なることを 見る

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { ADMIN_ACCOUNTS } from './admin.ts';
import type { AdBody, CouponBody, LiveCoupon } from './content.ts';
import { couponPoints, fetchContents, getUserContents, markCouponUsed, publishContent, redeemCoupon, saveContent, stopContent } from './contentStore.ts';
import { addDays, dayKey, now } from './dates.ts';
import { newUuid } from './ids.ts';
import { playOf, pointBalance } from './play.ts';
import { findUser, resetAll, updatePlay } from './store.ts';
import type { AdminAccount } from './types.ts';

const ME = 's-yamada'; // 1,280ポイント
const as = (role: AdminAccount['role']) => ADMIN_ACCOUNTS.find((a) => a.role === role)!;
const operator = as('operator');
const user = () => findUser(ME)!;
const coupon = (title: string) => getUserContents(ME).contents.find((c): c is LiveCoupon => c.kind === 'coupon' && c.body.title === title)!;
const titles = () => getUserContents(ME).contents.map((c) => c.body.title);
const AD: AdBody = { title: '新しい 広告', text: '本文', shop: '見本の お店', mark: 'shop', url: null, startsOn: null, endsOn: null, sample: true };
const COUPON: CouponBody = { title: '新しい 特典', text: '本文', shop: '見本の お店', mark: 'shop', how: '', cost: 10, stock: 1, startsOn: null, endsOn: null, sample: true };

async function put(body: CouponBody): Promise<string> {
  const id = newUuid();
  assert.equal((await saveContent(operator, id, 'coupon', body, 0)).status, 'ok');
  assert.equal((await publishContent(operator, id, 1)).status, 'ok');
  return id;
}

beforeEach(() => resetAll());

test('交換：ポイントが 1回だけ へり、もう一度 押しても 同じ 交換が 返る', async () => {
  const tea = coupon('あたたかい お茶 1ぱい');
  const first = await redeemCoupon(ME, tea);
  assert.equal(first.status, 'ok');
  assert.equal(pointBalance(user()), 1180);
  assert.equal(couponPoints(user()), 1180);
  assert.deepEqual(await redeemCoupon(ME, tea), first);
  assert.equal(pointBalance(user()), 1180);
  assert.deepEqual(playOf(user()).points, [{ id: `coupon:${tea.id}`, at: first.redemption!.redeemedAt, kind: 'coupon', points: -100, ref: tea.id }]);
});

test('同時に 2回 押しても 1回だけ', async () => {
  const tea = coupon('あたたかい お茶 1ぱい');
  await Promise.all([redeemCoupon(ME, tea), redeemCoupon(ME, tea)]);
  assert.equal(pointBalance(user()), 1180);
  assert.equal(getUserContents(ME).mine.length, 1);
});

test('足りない・おわった・止めた・かわった ときは 交換できず、ポイントも へらない', async () => {
  assert.equal((await redeemCoupon(ME, coupon('おひるの 定食'))).status, 'short');
  assert.equal(coupon('やきたて パン 1こ').soldOut, true);
  assert.equal((await redeemCoupon(ME, coupon('やきたて パン 1こ'))).status, 'sold_out');
  const flower = coupon('季節の 花 1本');
  assert.equal((await redeemCoupon(ME, { ...flower, body: { ...flower.body, cost: 1 } })).status, 'changed');
  await stopContent(operator, flower.id);
  assert.equal((await redeemCoupon(ME, flower)).status, 'gone');
  assert.equal(pointBalance(user()), 1280);
});

test('最後の 1つは 1人だけ。ほかの人には「おわりました」', async () => {
  const id = await put(COUPON);
  const last = coupon('新しい 特典');
  assert.equal((await redeemCoupon('s-tanaka', last)).status, 'ok');
  assert.equal((await redeemCoupon(ME, last)).status, 'sold_out');
  const { items } = await fetchContents(operator);
  assert.equal(items.find((i) => i.id === id)?.redeemed, 1);
});

test('使う：1回だけ。2回目は はじめの 日時が 返る。交換していない ものは 使えない', async () => {
  const tea = coupon('あたたかい お茶 1ぱい');
  assert.equal((await markCouponUsed(ME, tea.id)).status, 'gone');
  await redeemCoupon(ME, tea);
  const first = await markCouponUsed(ME, tea.id);
  assert.equal(first.status, 'ok');
  assert.deepEqual(await markCouponUsed(ME, tea.id), { status: 'used', redemption: first.redemption });
});

test('特典に 使えるのは 歩いて ためた ポイントだけ。もらった 分は 入れない（サーバーが 確かめられないため）', () => {
  updatePlay(ME, (p) => ({ ...p, points: [{ id: 'b', at: now().toISOString(), kind: 'bonus', points: 500, ref: 'x' }] }));
  assert.deepEqual([pointBalance(user()), couponPoints(user())], [1780, 1280]);
  // ガチャで 使って 残りが 少なく なったら、残りまで
  updatePlay(ME, (p) => ({ ...p, points: [...p.points, { id: 'g', at: now().toISOString(), kind: 'gacha', points: -1700, ref: 'g' }] }));
  assert.equal(couponPoints(user()), 80);
});

test('登録：下書きは 利用者に 出ない。公開すると 出て、直しても もう一度 公開するまで 前の まま。止めると 消える', async () => {
  const id = newUuid();
  await saveContent(operator, id, 'ad', AD, 0);
  assert.ok(!titles().includes('新しい 広告'));
  await publishContent(operator, id, 1);
  assert.ok(titles().includes('新しい 広告'));
  await saveContent(operator, id, 'ad', { ...AD, title: '直した 広告' }, 1);
  assert.ok(titles().includes('新しい 広告') && !titles().includes('直した 広告'));
  assert.equal((await publishContent(operator, id, 1)).status, 'changed');
  assert.equal((await publishContent(operator, id, 2)).status, 'ok');
  assert.ok(titles().includes('直した 広告'));
  await stopContent(operator, id);
  assert.ok(!titles().includes('直した 広告'));
});

test('登録：これから はじまる ものは 出さない。おわった 日の ものは 公開できない', async () => {
  const day = (n: number) => dayKey(addDays(now(), n));
  await put({ ...COUPON, title: 'あしたから', startsOn: day(1) });
  assert.ok(!titles().includes('あしたから'));
  const id = newUuid();
  await saveContent(operator, id, 'ad', { ...AD, endsOn: day(-1) }, 0);
  assert.equal((await publishContent(operator, id, 1)).status, 'over');
});

test('登録：施設の スタッフと ケアマネージャーは できない', async () => {
  const [item] = (await fetchContents(operator)).items;
  for (const account of [as('staff'), as('careManager')]) {
    assert.deepEqual(await fetchContents(account), { status: 'forbidden', items: [] });
    assert.equal((await saveContent(account, newUuid(), 'ad', AD, 0)).status, 'forbidden');
    assert.equal((await saveContent(account, item.id, item.kind, item.draft, item.rev)).status, 'forbidden');
    assert.equal((await publishContent(account, item.id, item.rev)).status, 'forbidden');
    assert.equal((await stopContent(account, item.id)).status, 'forbidden');
  }
});

test('はじめの状態に もどすと、交換も 登録も もとに もどる', async () => {
  await redeemCoupon(ME, coupon('あたたかい お茶 1ぱい'));
  await put(COUPON);
  resetAll();
  assert.deepEqual(getUserContents(ME).mine, []);
  assert.ok(!titles().includes('新しい 特典'));
});

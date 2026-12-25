// いくつもの タブで 同じ人を 開いたとき（監査 H-03）の テスト（npm test）。本物の store.ts・syncQueue.ts を タブごとに 動かす

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Device, World, type Tab } from './testDevices.ts';
import type { Profile } from './types.ts';

const PROFILE: Profile = {
  name: '高田 みどり',
  birthday: { year: 1946, month: 2, day: 28 },
  letter: 'M',
  nickname: 'みどり',
  gender: 'female',
  heightCm: 150,
  weightKg: 48,
  dailyGoalSteps: 4000,
};

async function twoTabs(options = { online: false, sync: false }) {
  const world = new World({ rpc: () => undefined });
  const device = new Device(world);
  const a = await device.open(options);
  const id = a.store.registerAppUser(PROFILE, true, new Date(world.now)).id;
  device.settleStorage();
  const b = await device.open(options);
  const at = () => new Date(world.now);
  const walk = (tab: Tab, steps: number) => tab.store.recordSteps(id, steps, at());
  const total = (tab: Tab) => Object.values(tab.store.findUser(id)!.days).reduce((x, y) => x + y, 0);
  const saved = async () => {
    const tab = await device.open(options);
    const u = tab.store.findUser(id)!;
    tab.close();
    return u;
  };
  return { world, device, a, b, id, at, walk, total, saved };
}

test('片方の タブの 古い中身で、もう片方の 新しい歩数や 変更を 上書きしない', async () => {
  const { device, a, b, id, at, walk, total, saved } = await twoTabs();
  walk(a, 1000);
  a.store.setShare(id, 'facility', false, at());
  device.settleStorage();
  // B は 開いたときの 中身（0歩・見せる）を おぼえている
  b.store.setTextSize(id, 'large');
  walk(b, 200);
  device.settleStorage();
  for (const u of [a.store.findUser(id)!, b.store.findUser(id)!, await saved()]) {
    assert.equal(Object.values(u.days)[0], 1200);
    assert.equal(u.game.totalSteps, 1200);
    assert.equal(u.shares.facility.agreed, false);
    assert.equal(u.textSize, 'large');
  }
  assert.equal(total(a), 1200);
});

test('ほとんど 同時に 書いて、あとの タブが 先の 記録を 消してしまっても、もどる。二重には 数えない', async () => {
  const { world, device, a, b, id, at, walk, saved } = await twoTabs();
  for (const first of [0, 1]) {
    // 届く順番を 入れかえる
    world.pick = (n) => (first === 0 ? 0 : n - 1);
    // おたがいの 書きこみが まだ 見えない うちに 書く
    walk(a, 1000);
    walk(b, 200);
    a.store.setGoal(id, 6000 + first, at());
    walk(a, 30);
    b.store.setShare(id, 'careManager', first === 1, at());
    walk(b, 4);
    device.settleStorage();
    const want = 1234 * (first + 1);
    for (const u of [a.store.findUser(id)!, b.store.findUser(id)!, await saved()]) {
      assert.equal(Object.values(u.days)[0], want);
      assert.equal(u.game.totalSteps, want);
      assert.equal(u.dailyGoalSteps, 6000 + first);
      assert.equal(u.shares.careManager.agreed, first === 1);
    }
  }
});

test('同時に 書いて あとから 当てなおす ときも、もっと あとの 変更を 古い値に もどさない', async () => {
  const { world, device, a, b, id, at } = await twoTabs();
  world.pick = () => 0;
  a.store.setGoal(id, 3000, at());
  a.store.setShare(id, 'facility', true, at());
  world.now += 5;
  b.store.setGoal(id, 8000, at());
  b.store.setShare(id, 'facility', false, at());
  device.settleStorage();
  for (const tab of [a, b]) {
    assert.equal(tab.store.findUser(id)!.dailyGoalSteps, 8000);
    assert.equal(tab.store.findUser(id)!.shares.facility.agreed, false);
  }
});

test('ガチャなどの 遊びの記録も、同時に 書いて 消えない。作りなおして 結果が かわることも ない', async () => {
  const { device, a, b, id } = await twoTabs();
  let made = 0;
  const gain = (tab: Tab, name: string) =>
    tab.store.updatePlay(id, (play) => {
      made += 1;
      return { ...play, gains: [...play.gains, { id: `${name}-${made}`, at: '2026-12-25T01:00:00.000Z', item: name, from: 'gacha' }] };
    });
  gain(a, 'ぼうし');
  gain(b, 'つえ');
  device.settleStorage();
  for (const tab of [a, b]) assert.deepEqual(tab.store.findUser(id)!.play!.gains.map((g) => g.item).sort(), ['つえ', 'ぼうし']);
  assert.equal(made, 2);
});

test('保存できない 端末でも 動きつづけ、保存できるように なったら のこる', async () => {
  const { device, a, b, id, walk, total, saved } = await twoTabs();
  assert.equal(a.storage.getStorageError(), false);
  let told = 0;
  a.storage.subscribeStorageError(() => void (told += 1));
  device.storageBroken = true;
  walk(a, 500);
  walk(a, 500);
  assert.equal(total(a), 1000);
  assert.equal(a.storage.getStorageError(), true);
  assert.equal(told, 1);
  assert.equal(Object.keys((await saved()).days).length, 0);
  device.storageBroken = false;
  walk(a, 1);
  device.settleStorage();
  assert.equal(a.storage.getStorageError(), false);
  assert.equal(total(a), 1001);
  assert.equal(total(b), 1001);
  assert.equal(b.store.findUser(id)!.game.totalSteps, 1001);
});

test('まっさらの 端末で 2つの タブを 同時に 開いても、端末の ID は 1つに そろう', async () => {
  const world = new World({ rpc: () => undefined });
  const device = new Device(world);
  const [a, b] = [await device.open({ sync: false }), await device.open({ sync: false })];
  const first = a.queue.getDeviceId();
  device.settleStorage();
  assert.equal(b.queue.getDeviceId(), first);
});

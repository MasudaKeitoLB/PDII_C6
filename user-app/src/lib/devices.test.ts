// 同じ人が いくつもの 端末を 使うとき（監査 H-03）の テスト（npm test）。本物の store.ts・sync.ts を 端末ごとに 動かす

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Device, World, type Tab } from './testDevices.ts';
import { ModelServer } from './testServer.ts';
import type { Profile } from './types.ts';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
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
const LOGIN = { name: PROFILE.name, birthday: PROFILE.birthday, letter: PROFILE.letter };

/** スマホで 登録し、タブレットでも 入った ところ */
async function phoneAndTablet() {
  const world = new World({ rpc: () => undefined });
  const server = new ModelServer(() => world.now);
  world.server = server;
  const devices = [new Device(world), new Device(world)];
  const run = (ms = 0) => world.advance(ms, devices);
  const phone = await devices[0].open();
  const id = phone.store.registerAppUser(PROFILE, true, new Date(world.now)).id;
  await run(MIN);
  const tablet = await devices[1].open();
  const login = tablet.sync.loginOnServer(LOGIN);
  await run();
  assert.deepEqual(await login, { status: 'ok' });
  await run(MIN);
  const at = () => new Date(world.now);
  const walk = (tab: Tab, steps: number) => void tab.store.recordSteps(id, steps, at());
  const user = (tab: Tab) => tab.store.findUser(id)!;
  const total = (tab: Tab) => Object.values(user(tab).days).reduce((x, y) => x + y, 0);
  return { world, server, devices, phone, tablet, id, run, at, walk, user, total };
}

test('スマホで 3,000歩・タブレットで 2,000歩なら、両方の 端末で 5,000歩に なり、冒険も 5,000歩分 進む', async () => {
  const { server, phone, tablet, id, run, walk, user, total } = await phoneAndTablet();
  walk(phone, 3000);
  walk(tablet, 2000);
  await run(2 * MIN);
  for (const tab of [phone, tablet]) {
    assert.equal(total(tab), 5000);
    assert.equal(user(tab).game.totalSteps, 5000);
  }
  // 冒険の 中身（レベル・ポイント・会った敵）も 同じ
  const { pending: a, ...phoneGame } = user(phone).game;
  const { pending: b, ...tabletGame } = user(tablet).game;
  assert.deepEqual(phoneGame, tabletGame);
  // 成果の画面に 出すのは、その端末で 歩いた分だけ
  assert.equal(a?.steps, 3000);
  assert.equal(b?.steps, 2000);
  assert.equal(server.total(id), 5000);
  assert.equal(server.people.get(id)!.game!.totalSteps, 5000);
});

test('取りこみを くり返しても 同じ結果。通信も ふえつづけない', async () => {
  const { world, phone, tablet, run, walk, user } = await phoneAndTablet();
  walk(phone, 1500);
  walk(tablet, 700);
  await run(3 * MIN);
  const before = [structuredClone(user(phone)), structuredClone(user(tablet))];
  const calls = world.calls.length;
  await run(10 * MIN);
  assert.deepEqual(user(phone), before[0]);
  assert.deepEqual(user(tablet), before[1]);
  // 60秒ごとに 1回ずつ 取りに行くだけ（送りなおしが つづかない）
  assert.deepEqual(new Set(world.calls.slice(calls)), new Set(['hoho_pull_user']));
  assert.equal(world.calls.length - calls, 20);
});

test('片方で 見せるのを やめると、もう片方の 画面も「見せていない」に なる。目標・呼び名・文字の大きさも 届く', async () => {
  const { phone, tablet, id, run, at, user } = await phoneAndTablet();
  phone.store.setShare(id, 'facility', false, at());
  phone.store.setGoal(id, 6000, at());
  phone.store.updateProfile(id, { nickname: 'みーちゃん' }, at());
  phone.store.setTextSize(id, 'xlarge', at());
  await run(2 * MIN);
  for (const tab of [phone, tablet]) {
    assert.equal(user(tab).shares.facility.agreed, false);
    assert.equal(user(tab).shares.careManager.agreed, true);
    assert.equal(user(tab).dailyGoalSteps, 6000);
    assert.equal(user(tab).nickname, 'みーちゃん');
    assert.equal(user(tab).textSize, 'xlarge');
  }
  // 施設・担当の 名前も サーバーから 入る
  assert.equal(user(tablet).facilityName, 'てまりフィットネス');
  assert.equal(user(tablet).careManagerName, '佐藤 恵子');
});

test('まだ 送っていない 変更は、取りこんだ 古い値で 上書きしない。送っている とちゅうに 変えたものも', async () => {
  const { world, phone, tablet, id, run, at, user } = await phoneAndTablet();
  tablet.store.setGoal(id, 3000, at());
  await run(MIN);
  // 取りに行った 返事を 待つ 間に 変える
  world.network = (f) => {
    if (f.name === 'hoho_pull_user' && f.tab === phone) {
      phone.store.setGoal(id, 8000, at());
      phone.store.setShare(id, 'facility', false, at());
      phone.store.updateProfile(id, { nickname: 'あとから' }, at());
      world.network = () => 'ok';
    }
    return 'ok';
  };
  phone.document.emit('visibilitychange');
  await run();
  assert.equal(user(phone).dailyGoalSteps, 8000);
  assert.equal(user(phone).shares.facility.agreed, false);
  assert.equal(user(phone).nickname, 'あとから');
  await run(2 * MIN);
  assert.equal(user(tablet).dailyGoalSteps, 8000);
  assert.equal(user(tablet).shares.facility.agreed, false);
  assert.equal(user(tablet).nickname, 'あとから');
});

test('圏外で 歩いた分も、つながったら 両方の 端末で そろう', async () => {
  const { world, server, phone, tablet, id, run, walk, user, total } = await phoneAndTablet();
  world.network = (f) => (f.tab === phone ? 'lost' : 'ok');
  for (let day = 0; day < 3; day++) {
    walk(phone, 1000);
    walk(tablet, 10);
    await run(DAY);
  }
  assert.equal(total(phone), 3000);
  world.network = () => 'ok';
  phone.window.emit('online');
  await run(2 * MIN);
  for (const tab of [phone, tablet]) {
    assert.equal(total(tab), 3030);
    assert.equal(user(tab).game.totalSteps, 3030);
    assert.deepEqual(user(tab).days, server.days(id));
  }
});

test('送れた しるしが 消えて 届いていなかった分・やめたことも、つぎの 取りこみで 送りなおす', async () => {
  const { server, phone, tablet, id, run, at, walk, user, total } = await phoneAndTablet();
  walk(phone, 400);
  phone.store.setShare(id, 'facility', false, at());
  // まだ 送っていない のに、送る項目だけが 消えた
  phone.queue.ackSent(phone.queue.getSyncData().outbox);
  await run(2 * MIN);
  assert.equal(server.total(id), 400);
  assert.equal(server.people.get(id)!.shares.facility.agreed, false);
  assert.equal(total(tablet), 400);
  assert.equal(user(tablet).shares.facility.agreed, false);
});

test('次の巡りを はじめたことは、ほかの端末が 前の巡りを 歩いていても もどらない', async () => {
  const { world, phone, tablet, id, run, walk, user } = await phoneAndTablet();
  const { LAP_END } = await import('./game.ts');
  // 1日 100,000歩までなので 日を かえて 歩く
  for (let left = LAP_END; left > 0; left -= 100_000) {
    walk(phone, Math.min(left, 100_000));
    await run(DAY);
  }
  assert.equal(user(tablet).game.pos, LAP_END);
  world.network = (f) => (f.tab === tablet ? 'lost' : 'ok');
  walk(tablet, 500);
  phone.store.startNextLap(id);
  walk(phone, 200);
  await run(2 * MIN);
  world.network = () => 'ok';
  tablet.window.emit('online');
  await run(3 * MIN);
  for (const tab of [phone, tablet]) {
    assert.equal(user(tab).game.lap, 2);
    assert.equal(user(tab).game.pos, 700);
    assert.equal(user(tab).game.totalSteps, LAP_END + 700);
  }
});

test('前の版の サーバー（変えた日時・合計を 返さない）でも、歩数と 冒険と 見せる相手は そろう', async () => {
  const { server, phone, tablet, id, run, at, walk, user, total } = await phoneAndTablet();
  server.old = true;
  walk(phone, 3000);
  walk(tablet, 2000);
  phone.store.setShare(id, 'careManager', false, at());
  phone.store.updateProfile(id, { nickname: 'かわった' }, at());
  await run(2 * MIN);
  for (const tab of [phone, tablet]) {
    assert.equal(total(tab), 5000);
    assert.equal(user(tab).game.totalSteps, 5000);
    assert.equal(user(tab).shares.careManager.agreed, false);
  }
  // どちらが あとか わからない 項目は、端末のものを 残す
  assert.equal(user(phone).nickname, 'かわった');
  assert.equal(user(tablet).nickname, 'みどり');
});

// ---------- 時計が 大きく ずれた 端末（監査 M-05） ----------

const TODAY = '2026-12-25';

for (const [label, skew] of [
  ['3日 進んだ', 3 * DAY],
  ['400日 進んだ', 400 * DAY],
  ['2日と すこし 進んだ', 2 * DAY + 20 * MIN],
] as const) {
  test(`${label}時計の 端末で 登録して 歩いても、歩数は 今日の 分として 届き、見せるのも やめられる`, async () => {
    const world = new World({ rpc: () => undefined });
    const server = new ModelServer(() => world.now);
    world.server = server;
    const device = new Device(world);
    device.skew = skew;
    const tab = await device.open();
    // 圏外の 間に 登録して 歩く
    world.network = () => 'lost';
    const { id } = tab.store.registerAppUser(PROFILE, true);
    tab.store.recordSteps(id, 800);
    await world.advance(MIN, [device]);
    tab.store.recordSteps(id, 200);
    tab.store.setShare(id, 'facility', false);
    world.network = () => 'ok';
    tab.window.emit('online');
    await world.advance(2 * MIN, [device]);
    const user = () => tab.store.findUser(id)!;
    assert.deepEqual(server.days(id), { [TODAY]: 1000 });
    assert.equal(server.people.get(id)!.shares.facility.agreed, false);
    // 表示も 今日に うつる。冒険は 二重に 進まない
    assert.deepEqual(shown(user()), { [TODAY]: 1000 });
    assert.equal(user().game.totalSteps, 1000);
    // そのあとの「いま」は サーバーに そろう
    tab.store.recordSteps(id, 50);
    tab.store.setShare(id, 'facility', true);
    await world.advance(MIN, [device]);
    assert.deepEqual(server.days(id), { [TODAY]: 1050 });
    assert.equal(server.people.get(id)!.shares.facility.agreed, true);
    assert.equal(user().shares.facility.agreed, true);
    // 開きなおしても 同じ（二重に うつさない）
    tab.close();
    const again = await device.open();
    await world.advance(2 * MIN, [device]);
    assert.deepEqual(shown(again.store.findUser(id)!), { [TODAY]: 1050 });
    assert.equal(again.store.findUser(id)!.game.totalSteps, 1050);
    assert.equal(server.total(id), 1050);
  });
}

/** 0歩の 日を のぞいた 表示 */
const shown = (u: { days: Record<string, number> }) => Object.fromEntries(Object.entries(u.days).filter(([, n]) => n > 0));

test('登録した日より 前に おくれた 時計の 端末で 歩いても、歩数と 見せるのを やめたことが 届く', async () => {
  const { world, server, devices, phone, tablet, id, run, walk, user, total } = await phoneAndTablet();
  walk(phone, 100);
  await run(MIN);
  tablet.close();
  devices[1].skew = -40 * DAY;
  const slow = await devices[1].open();
  world.network = (f) => (f.tab === slow ? 'lost' : 'ok');
  slow.store.recordSteps(id, 300);
  slow.store.setShare(id, 'careManager', false);
  slow.store.setGoal(id, 2500);
  await run(MIN);
  world.network = () => 'ok';
  slow.window.emit('online');
  await run(3 * MIN);
  assert.equal(server.total(id), 400);
  assert.equal(server.people.get(id)!.shares.careManager.agreed, false);
  assert.deepEqual(server.days(id), { [TODAY]: 400 });
  for (const tab of [phone, slow]) {
    assert.equal(total(tab), 400);
    assert.equal(user(tab).game.totalSteps, 400);
    assert.equal(user(tab).shares.careManager.agreed, false);
    assert.equal(user(tab).dailyGoalSteps, 2500);
  }
});

test('進んだ 時計の 端末で 変えた 目標でも、あとから 管理者が 変えた 目標に かわる', async () => {
  const world = new World({ rpc: () => undefined });
  const server = new ModelServer(() => world.now);
  world.server = server;
  const device = new Device(world);
  device.skew = 9 * DAY;
  const tab = await device.open();
  const { id } = tab.store.registerAppUser(PROFILE, true);
  await world.advance(5000, [device]);
  tab.store.setGoal(id, 7000);
  tab.sync.sendOnHide();
  await world.advance(5000, [device]);
  const person = server.people.get(id)!;
  assert.equal(person.profile.dailyGoalSteps, 7000);
  person.profile.dailyGoalSteps = 3000;
  person.goalChangedAt = world.now;
  await world.advance(2 * MIN, [device]);
  assert.equal(tab.store.findUser(id)!.dailyGoalSteps, 3000);
  assert.equal(person.profile.dailyGoalSteps, 3000);
});

test('サーバーが 受けとらなかった 変更は、画面を サーバーの 記録に そろえる。送りつづけない', async () => {
  const { world, server, phone, id, run, at, user } = await phoneAndTablet();
  // 値が 不正（-999歩）
  phone.store.setGoal(id, -999, at());
  phone.store.recordSteps(id, 10, at());
  await run(12_000);
  assert.equal(server.total(id), 10);
  assert.equal(user(phone).dailyGoalSteps, 4000);
  assert.equal(phone.queue.getAccount(id)!.lastSyncWarning, null);
  // 見せるのを やめたことが 通らなかったら、見えている ままだと わかるように もどす
  const rpc = server.rpc.bind(server);
  let refusing = true;
  server.rpc = (name, args) => (name === 'hoho_push_changes' && refusing ? { status: 'ok', received_at: at().toISOString(), skipped: args.p_changes.length } : rpc(name, args));
  phone.store.setShare(id, 'facility', false, at());
  await run(12_000);
  assert.equal(user(phone).shares.facility.agreed, true);
  refusing = false;
  const calls = world.calls.length;
  await run(3 * MIN);
  assert.ok(!world.calls.slice(calls).includes('hoho_push_changes'));
  phone.store.setShare(id, 'facility', false, at());
  await run(MIN);
  assert.equal(server.people.get(id)!.shares.facility.agreed, false);
  assert.equal(user(phone).shares.facility.agreed, false);
});

test('まる1日より 小さい ずれなら、端末に 出ている 日付の まま 数える', async () => {
  const world = new World({ rpc: () => undefined });
  const server = new ModelServer(() => world.now);
  world.server = server;
  const device = new Device(world);
  device.skew = 20 * 60 * MIN;
  const tab = await device.open();
  const { id } = tab.store.registerAppUser(PROFILE, true);
  tab.store.recordSteps(id, 100);
  await world.advance(2 * MIN, [device]);
  tab.store.recordSteps(id, 20);
  await world.advance(MIN, [device]);
  assert.deepEqual(server.days(id), { '2026-12-26': 120 });
  assert.deepEqual(shown(tab.store.findUser(id)!), { '2026-12-26': 120 });
  assert.equal(tab.store.findUser(id)!.game.totalSteps, 120);
});

test('つながる前に 1日 進んだ 日付で 数えた分は、サーバーが 受けとるので そのまま。つながったあとは 正しい日に なる', async () => {
  const world = new World({ rpc: () => undefined });
  const server = new ModelServer(() => world.now);
  world.server = server;
  const device = new Device(world);
  device.skew = DAY + 20 * MIN;
  const tab = await device.open();
  const { id } = tab.store.registerAppUser(PROFILE, true);
  tab.store.recordSteps(id, 100);
  await world.advance(2 * MIN, [device]);
  tab.store.recordSteps(id, 20);
  await world.advance(MIN, [device]);
  assert.deepEqual(server.days(id), { [TODAY]: 20, '2026-12-26': 100 });
  assert.deepEqual(shown(tab.store.findUser(id)!), server.days(id));
  assert.equal(tab.store.findUser(id)!.game.totalSteps, 120);
});

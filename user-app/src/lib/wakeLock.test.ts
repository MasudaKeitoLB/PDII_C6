import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWakeKeeper, WAKE_IDLE_MS, WAKE_RETRY_MS, type WakeSentinel } from './wakeLock.ts';

/** にせの 時計と、たのまれた 数を 数える にせの ブラウザ */
function fake({ supported = true } = {}) {
  let time = 1_000_000;
  let nextId = 1;
  const timers = new Map<number, { at: number; run: () => void }>();
  const sentinels: { released: boolean; release(): Promise<void> }[] = [];
  const state = { mode: 'ok' as 'ok' | 'reject' | 'slow', asked: 0, open: null as (() => void) | null };
  const request = () => {
    state.asked += 1;
    if (state.mode === 'reject') return Promise.reject(new DOMException('no', 'NotAllowedError'));
    const s = {
      released: false,
      release() {
        s.released = true;
        return Promise.resolve();
      },
    };
    sentinels.push(s);
    if (state.mode === 'slow') return new Promise<WakeSentinel>((r) => (state.open = () => r(s)));
    return Promise.resolve<WakeSentinel>(s);
  };
  const keeper = createWakeKeeper({
    request: supported ? request : null,
    now: () => time,
    setTimer: (run, ms) => {
      timers.set(nextId, { at: time + ms, run });
      return nextId++;
    },
    clearTimer: (id) => timers.delete(id),
  });
  const settle = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  const pass = async (ms: number) => {
    const end = time + ms;
    for (;;) {
      const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]);
      time = Math.max(time, due[1].at);
      due[1].run();
      await settle();
    }
    time = end;
    await settle();
  };
  const held = () => sentinels.filter((s) => !s.released).length;
  return { keeper, state, sentinels, settle, pass, held, timers };
}

test('使う場面に なったら 1回 たのみ、はなれたら 返す', async () => {
  const f = fake();
  f.keeper.setActive(true);
  await f.settle();
  assert.equal(f.held(), 1);
  f.keeper.setActive(true);
  f.keeper.touch();
  await f.settle();
  assert.equal(f.state.asked, 1);
  f.keeper.setActive(false);
  assert.equal(f.held(), 0);
  assert.equal(f.timers.size, 0, '見はりが のこっている');
});

test('10分 動きが なければ やめ、また 動いたら たのみなおす', async () => {
  const f = fake();
  f.keeper.setActive(true);
  await f.settle();
  await f.pass(WAKE_IDLE_MS - 1);
  assert.equal(f.held(), 1);
  await f.pass(1);
  assert.equal(f.held(), 0);
  f.keeper.touch();
  await f.settle();
  assert.equal(f.held(), 1);
  assert.equal(f.state.asked, 2);
});

test('10分は 最後の 動きから 数える', async () => {
  const f = fake();
  f.keeper.setActive(true);
  await f.settle();
  await f.pass(WAKE_IDLE_MS / 2);
  f.keeper.touch();
  await f.pass(WAKE_IDLE_MS - 1);
  assert.equal(f.held(), 1);
  await f.pass(1);
  assert.equal(f.held(), 0);
});

test('裏に 回って もどると たのみなおす（ブラウザが 取り上げた あと）', async () => {
  const f = fake();
  f.keeper.setActive(true);
  await f.settle();
  f.sentinels[0].released = true;
  f.keeper.setActive(false);
  f.keeper.setActive(true);
  await f.settle();
  assert.equal(f.held(), 1);
  assert.equal(f.state.asked, 2);
});

test('ことわられても こわれず、歩くたびには たのまない。しばらくして 動いたら もう一度 たのむ', async () => {
  const f = fake();
  f.state.mode = 'reject';
  f.keeper.setActive(true);
  await f.settle();
  for (let i = 0; i < 10; i++) f.keeper.touch();
  await f.settle();
  assert.equal(f.state.asked, 1);
  f.state.mode = 'ok';
  await f.pass(WAKE_RETRY_MS);
  f.keeper.touch();
  await f.settle();
  assert.equal(f.held(), 1);
});

test('表示中に 取り上げられたら、次に 動いたとき たのみなおす', async () => {
  const f = fake();
  f.keeper.setActive(true);
  await f.settle();
  f.sentinels[0].released = true;
  await f.pass(WAKE_RETRY_MS);
  f.keeper.touch();
  await f.settle();
  assert.equal(f.held(), 1);
});

test('返事を 待っている間に 画面を はなれたら、届いた分は すぐ 返す', async () => {
  const f = fake();
  f.state.mode = 'slow';
  f.keeper.setActive(true);
  f.keeper.setActive(false);
  f.state.open?.();
  await f.settle();
  assert.equal(f.held(), 0);
});

test('返事を 待っている間に はなれて もどり、その返事が ことわりでも、もう一度 たのむ', async () => {
  const f = fake();
  f.state.mode = 'reject';
  f.keeper.setActive(true);
  f.keeper.setActive(false);
  f.state.mode = 'ok';
  f.keeper.setActive(true);
  await f.settle();
  await f.settle();
  assert.equal(f.held(), 1);
});

test('使えないブラウザでも 何も 起きない', async () => {
  const f = fake({ supported: false });
  f.keeper.setActive(true);
  f.keeper.touch();
  await f.pass(WAKE_IDLE_MS);
  f.keeper.setActive(false);
  assert.equal(f.state.asked, 0);
});

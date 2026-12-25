import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HOLD_SLOP_PX, holdProgress, isAssistiveClick, LOCK_SNOOZE_MS, lockSnoozed, UNLOCK_HOLD_MS, withinHoldArea } from './walkLock.ts';

test('3秒 押しつづけて はじめて おわる。あと 何秒 は 3・2・1', () => {
  assert.deepEqual(holdProgress(0), { ratio: 0, secondsLeft: 3, done: false });
  assert.equal(holdProgress(1200).secondsLeft, 2);
  assert.equal(holdProgress(UNLOCK_HOLD_MS - 1).done, false);
  assert.equal(holdProgress(UNLOCK_HOLD_MS - 1).secondsLeft, 1);
  assert.deepEqual(holdProgress(UNLOCK_HOLD_MS + 50), { ratio: 1, secondsLeft: 0, done: true });
  assert.equal(holdProgress(-10).ratio, 0);
});

test('外したあとは 1分だけ ロックを 出さない', () => {
  const now = 5_000_000;
  const until = now + LOCK_SNOOZE_MS;
  assert.equal(lockSnoozed(0, now), false);
  assert.equal(lockSnoozed(until, now), true);
  assert.equal(lockSnoozed(until, until - 1), true);
  assert.equal(lockSnoozed(until, until), false);
  // 端末の 時計が 1時間 もどされても、出さないままに しない
  assert.equal(lockSnoozed(until, now - 3_600_000), false);
});

test('指が 少し ずれても つづく。大きく はなれたら やめる', () => {
  const box = { left: 20, right: 370, top: 600, bottom: 660 };
  assert.equal(withinHoldArea(200, 630, box), true);
  assert.equal(withinHoldArea(200, 600 - HOLD_SLOP_PX, box), true);
  assert.equal(withinHoldArea(200, 599 - HOLD_SLOP_PX, box), false);
  assert.equal(withinHoldArea(371 + HOLD_SLOP_PX, 630, box), false);
});

test('読み上げの「押した」だけを 見分ける（ふつうの 1回押しは ちがう）', () => {
  assert.equal(isAssistiveClick({ detail: 1, buttons: 0 }, false), false);
  assert.equal(isAssistiveClick({ detail: 1, buttons: 0 }, true), false);
  assert.equal(isAssistiveClick({ detail: 0, buttons: 0 }, false), true);
  assert.equal(isAssistiveClick({ detail: 1, buttons: 1 }, true), true);
});

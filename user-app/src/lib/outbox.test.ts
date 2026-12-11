// 送信待ちの 扱いの テスト（npm test）

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ackItems, BATCH_MAX, itemKey, nextBase, nextDelay, RETRY_FIRST_MS, RETRY_MAX_MS, takeBatch, upsertItem, type ChangeBody, type OutboxItem } from './outbox.ts';

const A = 'a0000000-0000-4000-8000-000000000001';
const B = 'b0000000-0000-4000-8000-000000000002';
const day = (date: string, steps: number): ChangeBody => ({ type: 'day', date, steps, at: '2026-12-04T00:00:00.000Z' });

test('itemKey：同じ項目は 同じ名前、ちがう項目は ちがう名前', () => {
  assert.equal(itemKey(A, day('2026-12-04', 10)), itemKey(A, day('2026-12-04', 99)));
  assert.notEqual(itemKey(A, day('2026-12-04', 10)), itemKey(A, day('2026-12-05', 10)));
  assert.notEqual(itemKey(A, day('2026-12-04', 10)), itemKey(B, day('2026-12-04', 10)));
  assert.notEqual(
    itemKey(A, { type: 'share', target: 'facility', agreed: true, changedAt: 'x' }),
    itemKey(A, { type: 'share', target: 'careManager', agreed: true, changedAt: 'x' }),
  );
});

test('upsertItem：同じ項目は 1件のまま あたらしい値に かわり、rev が ふえる', () => {
  let list: OutboxItem[] = [];
  list = upsertItem(list, A, day('2026-12-04', 10));
  list = upsertItem(list, A, day('2026-12-05', 5));
  list = upsertItem(list, A, day('2026-12-04', 25));
  assert.equal(list.length, 2);
  const first = list.find((x) => x.key === itemKey(A, day('2026-12-04', 0)));
  assert.deepEqual(first?.body, day('2026-12-04', 25));
  assert.equal(first?.rev, 2);
  assert.equal(list.find((x) => x.key === itemKey(A, day('2026-12-05', 0)))?.rev, 1);
});

test('upsertItem：もとの 一覧は かえない', () => {
  const list = upsertItem([], A, day('2026-12-04', 10));
  const snapshot = JSON.stringify(list);
  upsertItem(list, A, day('2026-12-04', 99));
  assert.equal(JSON.stringify(list), snapshot);
});

test('takeBatch：その人の分だけ、古い順に、200件まで', () => {
  let list: OutboxItem[] = [];
  for (let i = 0; i < 250; i += 1) list = upsertItem(list, A, day(`2026-01-${String(i).padStart(3, '0')}`, i + 1));
  list = upsertItem(list, B, day('2026-12-04', 1));
  const batch = takeBatch(list, A);
  assert.equal(batch.length, BATCH_MAX);
  assert.ok(batch.every((x) => x.userId === A));
  assert.equal((batch[0].body as { date: string }).date, '2026-01-000');
  assert.equal(takeBatch(list, B).length, 1);
  assert.equal(takeBatch(list, A, 3).length, 3);
});

test('ackItems：送れた項目を 消す。送っている間に かわった項目（rev が ちがう）は 残す', () => {
  let list: OutboxItem[] = [];
  list = upsertItem(list, A, day('2026-12-04', 10));
  list = upsertItem(list, A, day('2026-12-05', 5));
  const sent = takeBatch(list, A);
  // 送っている間に 12-04 の値が かわった
  list = upsertItem(list, A, day('2026-12-04', 30));
  const rest = ackItems(list, sent);
  assert.equal(rest.length, 1);
  assert.deepEqual(rest[0].body, day('2026-12-04', 30));
});

test('nextBase：2秒から 2倍ずつ、最大5分', () => {
  assert.equal(nextBase(null), RETRY_FIRST_MS);
  assert.equal(nextBase(2000), 4000);
  assert.equal(nextBase(160_000), RETRY_MAX_MS);
  assert.equal(nextBase(RETRY_MAX_MS), RETRY_MAX_MS);
});

test('nextDelay：基準の ±20% の 中に おさまる', () => {
  assert.equal(nextDelay(null, () => 0.5), RETRY_FIRST_MS);
  assert.equal(nextDelay(null, () => 0), Math.round(RETRY_FIRST_MS * 0.8));
  assert.equal(nextDelay(null, () => 1), Math.round(RETRY_FIRST_MS * 1.2));
  assert.equal(nextDelay(RETRY_MAX_MS, () => 0.5), RETRY_MAX_MS);
  for (let i = 0; i < 100; i += 1) {
    const d = nextDelay(10_000);
    assert.ok(d >= 16_000 && d <= 24_000, `${d}`);
  }
});

// 歩く力の 記録の テスト（npm test）

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { ADMIN_ACCOUNTS } from './admin.ts';
import { dayKey, now } from './dates.ts';
import { newUuid } from './ids.ts';
import { resetAll, setShare } from './store.ts';
import type { AdminAccount } from './types.ts';
import { changeText, dayText, emptyForm, formOf, historyOf, parseWalkTest, readForm, WALK_TEST_KINDS, type WalkTest } from './walktest.ts';
import { fetchMyWalkTests, fetchStaffWalkTests, removeWalkTest, saveWalkTest } from './walktestStore.ts';

const ME = 's-yamada';
const as = (role: AdminAccount['role']) => ADMIN_ACCOUNTS.find((a) => a.role === role)!;
const staff = as('staff');
const TODAY = '2026-12-25';
const INPUT = { testedOn: dayKey(now()), results: { 'walk-5m': 6 }, note: '' };

beforeEach(() => resetAll());

test('readForm：全角や 空きも 読む。はからなかった 種類は 空で よい', () => {
  assert.deepEqual(readForm({ testedOn: TODAY, seconds: { 'walk-5m': ' ６．２ ', 'one-leg': '' }, note: ' つえ ' }, TODAY), { ok: true, input: { testedOn: TODAY, results: { 'walk-5m': 6.2 }, note: 'つえ' } });
});

test('readForm：おかしな 数・先の 日付・長い 一言は 止める', () => {
  const errors = (over: object) => {
    const r = readForm({ testedOn: TODAY, seconds: { 'walk-5m': '6' }, note: '', ...over }, TODAY);
    return r.ok ? [] : Object.keys(r.errors);
  };
  assert.deepEqual(errors({}), []);
  for (const v of ['0', '-3', '300.1', '6.25', '1e2', 'ろく', '6秒', '62000']) assert.deepEqual(errors({ seconds: { 'walk-5m': v } }), ['walk-5m'], v);
  assert.deepEqual(errors({ seconds: {} }), ['results']);
  assert.deepEqual(errors({ testedOn: '2026-12-26' }), ['testedOn']);
  assert.deepEqual(errors({ testedOn: '' }), ['testedOn']);
  assert.deepEqual(errors({ note: 'あ'.repeat(61) }), ['note']);
  assert.deepEqual(readForm(emptyForm(TODAY), TODAY).ok, false);
});

test('表示：前との ちがいは 秒数だけを 言う。種類ごとに 新しい順', () => {
  assert.deepEqual([changeText(6.2, 6.8), changeText(6.8, 6.2), changeText(6, 6)], ['前より 0.6秒 短い', '前より 0.6秒 長い', '前と 同じ']);
  assert.equal(dayText('2026-01-05', TODAY), '1月5日');
  assert.equal(dayText('2025-11-20', TODAY), '2025年 11月20日');
  const list: WalkTest[] = [
    { id: 'a', testedOn: '2026-10-01', results: { 'walk-5m': 7 }, note: '' },
    { id: 'b', testedOn: '2026-12-01', results: { 'walk-5m': 6, 'one-leg': 9 }, note: 'x' },
  ];
  assert.deepEqual(historyOf(list, 'walk-5m').map((h) => h.seconds), [6, 7]);
  assert.deepEqual(historyOf(list, 'one-leg').map((h) => h.id), ['b']);
});

test('parseWalkTest：知らない 種類・おかしな 秒数は 出さない', () => {
  assert.deepEqual(parseWalkTest({ id: 'a', testedOn: '2026-12-01', results: { 'walk-5m': 6, nazo: 3, 'one-leg': -1 }, note: 5 }), { id: 'a', testedOn: '2026-12-01', results: { 'walk-5m': 6 }, note: '' });
  assert.equal(parseWalkTest({ id: 'a', testedOn: 'x', results: {} }), null);
  assert.equal(new Set(WALK_TEST_KINDS.map((k) => k.id)).size, WALK_TEST_KINDS.length);
});

test('見本：スタッフが 入れて・直して・取り消せる。本人の 画面に すぐ 出る', async () => {
  const before = (await fetchMyWalkTests(ME)).tests.length;
  const id = newUuid();
  assert.equal(await saveWalkTest(staff, ME, id, 0, INPUT), 'ok');
  assert.equal(await saveWalkTest(staff, ME, id, 0, INPUT), 'changed');
  assert.equal(await saveWalkTest(staff, ME, id, 1, { ...INPUT, note: '直しました' }), 'ok');
  const [first] = (await fetchMyWalkTests(ME)).tests;
  assert.deepEqual([first.id, first.note], [id, '直しました']);
  assert.deepEqual(formOf(first).seconds, { 'walk-5m': '6' });
  assert.equal(await removeWalkTest(staff, ME, id, 1), 'changed');
  assert.equal(await removeWalkTest(staff, ME, id, 2), 'ok');
  assert.equal((await fetchMyWalkTests(ME)).tests.length, before);
});

test('見本：スタッフ いがいと、見せるのを やめた人の 記録は あつかえない。本人には 見えたまま', async () => {
  for (const role of ['careManager', 'operator'] as const) {
    assert.deepEqual(await fetchStaffWalkTests(as(role), ME), { status: 'forbidden', tests: [] });
    assert.equal(await saveWalkTest(as(role), ME, newUuid(), 0, INPUT), 'forbidden');
  }
  assert.equal((await fetchStaffWalkTests(staff, ME)).tests.length, 3);
  setShare(ME, 'facility', false);
  assert.deepEqual(await fetchStaffWalkTests(staff, ME), { status: 'forbidden', tests: [] });
  assert.equal(await saveWalkTest(staff, ME, newUuid(), 0, INPUT), 'forbidden');
  assert.equal((await fetchMyWalkTests(ME)).tests.length, 3);
});

// お知らせの 決まりの テスト（npm test）

import assert from 'node:assert/strict';
import { beforeEach, test, type TestContext } from 'node:test';
import { decideNotice, deviceNotice, getNoticeLog, markNoticesRead, notifyOnce, setNoticePref, type NoticeLog } from './notices.ts';
import { newPlay } from './play.ts';
import { resetAll } from './store.ts';

const ME = 's-yamada';
const ON = { goal: true, quest: true, thanks: true, changedAt: null };
const LOG: NoticeLog = { lastDay: null, keys: [], list: [] };
const at = (h: number, m = 0, day = 10) => new Date(2026, 5, day, h, m);
const texts = () => getNoticeLog(ME).list.map((n) => n.text);
const clock = (t: TestContext, date: Date) => t.mock.timers.enable({ apis: ['Date'], now: date });

beforeEach(() => resetAll());

test('はじめは ぜんぶ 切', () => {
  assert.deepEqual(newPlay().notices, { goal: false, quest: false, thanks: false, changedAt: null });
  assert.equal(decideNotice(newPlay().notices, LOG, 'goal', 'a', at(12)), 'off');
});

test('朝8時から 夜7時の 前まで', () => {
  const when = (h: number, m = 0) => decideNotice(ON, LOG, 'goal', 'a', at(h, m));
  assert.deepEqual([when(7, 59), when(8), when(18, 59), when(19), when(0)], ['night', 'show', 'show', 'night', 'night']);
});

test('1日 1回まで（種類が ちがっても）。同じ できごとは 2回 出さない', () => {
  const log = { ...LOG, lastDay: '2026-06-10', keys: ['goal:a'] };
  assert.equal(decideNotice(ON, log, 'quest', 'b', at(12)), 'today');
  assert.equal(decideNotice(ON, log, 'quest', 'b', at(12, 0, 11)), 'show');
  assert.equal(decideNotice(ON, log, 'goal', 'a', at(12, 0, 11)), 'seen');
});

test('notifyOnce：切の ときは 何も 残さない。入に した 種類だけ 出る', (t) => {
  clock(t, at(12));
  notifyOnce(ME, 'goal', 'd1', '目標に とどきました');
  assert.deepEqual(getNoticeLog(ME), { lastDay: null, keys: [], list: [] });
  setNoticePref(ME, 'goal', true);
  notifyOnce(ME, 'quest', 'q1', 'おだいが はじまりました');
  assert.deepEqual(texts(), []);
  notifyOnce(ME, 'goal', 'd1', '目標に とどきました');
  notifyOnce(ME, 'goal', 'd1', '目標に とどきました');
  assert.deepEqual(texts(), ['目標に とどきました']);
  notifyOnce('inai-hito', 'goal', 'd1', 'x');
});

test('notifyOnce：夜に 出さなかった お知らせは、つぎの 日の 昼に 呼ばれたら 出る', (t) => {
  setNoticePref(ME, 'thanks', true);
  clock(t, at(20));
  notifyOnce(ME, 'thanks', 'k', 'ありがとうが とどきました');
  assert.deepEqual(texts(), []);
  t.mock.timers.setTime(at(9, 0, 11).getTime());
  notifyOnce(ME, 'thanks', 'k', 'ありがとうが とどきました');
  assert.deepEqual(texts(), ['ありがとうが とどきました']);
});

test('残すのは 新しい 10件まで。「わかりました」で ホームからは しまう', (t) => {
  setNoticePref(ME, 'goal', true);
  clock(t, at(12, 0, 1));
  for (let d = 1; d <= 12; d++) {
    t.mock.timers.setTime(at(12, 0, d).getTime());
    notifyOnce(ME, 'goal', `d${d}`, `${d}日`);
  }
  assert.equal(texts().length, 10);
  assert.equal(texts()[0], '12日');
  markNoticesRead(ME);
  assert.ok(getNoticeLog(ME).list.every((n) => n.read));
});

test('deviceNotice：ことわられた・使えない・iPhone で ホーム画面に 足していない を 分ける', () => {
  const of = (permission: string | null, os: 'ios' | 'android' | 'other', standalone = false) => deviceNotice({ permission, os, standalone });
  assert.equal(of(null, 'ios'), 'ios-home');
  assert.equal(of(null, 'ios', true), 'unsupported');
  assert.equal(of(null, 'android'), 'unsupported');
  assert.equal(of('default', 'ios', true), 'ask');
  assert.equal(of('granted', 'android'), 'granted');
  assert.equal(of('denied', 'other'), 'denied');
});

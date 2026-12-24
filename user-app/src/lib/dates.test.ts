// 日付の あつかいの テスト（npm test）。日ごとの記録は 端末の時刻で 日付に 分ける。
// 日時は すべて 端末の時刻（new Date(年, 月, 日, …)）で 作るので、どの 時間帯で 流しても 同じ 結果になる

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addDays,
  ageOn,
  dayKey,
  formatDateTime,
  formatMonthDay,
  formatReceived,
  formatTime,
  isSameDay,
  lastDays,
  monthLabelIndexes,
  startOfDay,
  WEEKDAYS,
} from './dates.ts';

const at = (y: number, m: number, d: number, h = 0, min = 0, s = 0) => new Date(y, m - 1, d, h, min, s);

test('dayKey：端末の時刻の 日付に 分ける。0時の 前と後で 別の日', () => {
  assert.equal(dayKey(at(2026, 3, 5)), '2026-03-05');
  assert.equal(dayKey(at(2026, 12, 25, 23, 59, 59)), '2026-12-25');
  assert.equal(dayKey(at(2026, 12, 26, 0, 0, 0)), '2026-12-26');
  // 世界時と 日付が ずれる 朝と 夜でも 端末の 日付
  assert.equal(dayKey(at(2027, 1, 1, 0, 30)), '2027-01-01');
  assert.equal(dayKey(at(2026, 12, 31, 23, 30)), '2026-12-31');
});

test('startOfDay・isSameDay：時刻を 落とす。元の 値は かえない', () => {
  const d = at(2026, 12, 25, 18, 45, 12);
  const start = startOfDay(d);
  assert.deepEqual([start.getHours(), start.getMinutes(), start.getSeconds(), start.getDate()], [0, 0, 0, 25]);
  assert.equal(d.getHours(), 18);
  assert.ok(isSameDay(at(2026, 12, 25, 0, 0), at(2026, 12, 25, 23, 59)));
  assert.ok(!isSameDay(at(2026, 12, 25, 23, 59), at(2026, 12, 26, 0, 0)));
});

test('addDays：月末・年末・うるう年を またぐ。時刻は そのまま', () => {
  assert.equal(dayKey(addDays(at(2026, 1, 31), 1)), '2026-02-01');
  assert.equal(dayKey(addDays(at(2026, 2, 28), 1)), '2026-03-01');
  assert.equal(dayKey(addDays(at(2024, 2, 28), 1)), '2024-02-29');
  assert.equal(dayKey(addDays(at(2024, 3, 1), -1)), '2024-02-29');
  assert.equal(dayKey(addDays(at(2026, 12, 31), 1)), '2027-01-01');
  assert.equal(dayKey(addDays(at(2027, 1, 3), -7)), '2026-12-27');
  const moved = addDays(at(2026, 5, 10, 14, 5, 9), 3);
  assert.deepEqual([moved.getDate(), moved.getHours(), moved.getMinutes(), moved.getSeconds()], [13, 14, 5, 9]);
});

test('lastDays：今日を ふくむ n日分を 古い日から。どれも 0時', () => {
  const days = lastDays(at(2026, 3, 2, 15, 0), 4);
  assert.deepEqual(days.map(dayKey), ['2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02']);
  assert.ok(days.every((d) => d.getHours() === 0 && d.getMinutes() === 0));
  assert.deepEqual(lastDays(at(2024, 3, 1), 2).map(dayKey), ['2024-02-29', '2024-03-01']);
  assert.deepEqual(lastDays(at(2026, 12, 25), 1).map(dayKey), ['2026-12-25']);
});

test('lastDays：夏時間の 切りかえが ある 時間帯でも 日が 抜けたり 重なったり しない', () => {
  for (const today of [at(2026, 3, 15, 12), at(2026, 11, 8, 12)]) {
    const keys = lastDays(today, 30).map(dayKey);
    assert.equal(new Set(keys).size, 30);
    assert.equal(keys[29], dayKey(today));
  }
});

test('monthLabelIndexes：最初・7日後・14日後・21日後・今日（R-02）。今日と 重なる 位置は 1つだけ', () => {
  assert.deepEqual(monthLabelIndexes(30), [0, 7, 14, 21, 29]);
  assert.deepEqual(monthLabelIndexes(22), [0, 7, 14, 21]);
  assert.deepEqual(monthLabelIndexes(8), [0, 7]);
  assert.deepEqual(monthLabelIndexes(7), [0, 6]);
  assert.deepEqual(monthLabelIndexes(1), [0]);
});

test('WEEKDAYS：Date の 曜日の番号と そろう', () => {
  assert.equal(WEEKDAYS[at(2026, 12, 25).getDay()], '金');
  assert.equal(WEEKDAYS[at(2026, 12, 27).getDay()], '日');
  assert.equal(WEEKDAYS.length, 7);
});

test('formatMonthDay・formatTime・formatDateTime：分は 2けた、時と 月日は そのまま', () => {
  assert.equal(formatMonthDay(at(2026, 1, 5)), '1月5日');
  assert.equal(formatTime(at(2026, 1, 5, 9, 5)), '9:05');
  assert.equal(formatTime(at(2026, 1, 5, 0, 0)), '0:00');
  assert.equal(formatDateTime(at(2026, 10, 23, 10, 40)), '10月23日 10:40');
});

test('formatReceived：今日は 時刻、昨日は「昨日 18:05」、それより前は「○日前」', () => {
  const today = at(2026, 12, 25, 10, 40);
  assert.equal(formatReceived(at(2026, 12, 25, 10, 32), today), '10:32');
  assert.equal(formatReceived(at(2026, 12, 25, 0, 0), today), '0:00');
  assert.equal(formatReceived(at(2026, 12, 24, 18, 5), today), '昨日 18:05');
  assert.equal(formatReceived(at(2026, 12, 23, 23, 59), today), '2日前');
  assert.equal(formatReceived(at(2026, 12, 22, 17, 40), today), '3日前');
});

test('formatReceived：時間の 長さでは なく 日付の ちがいで 数える（0時を またぐと すぐ「昨日」）', () => {
  assert.equal(formatReceived(at(2026, 12, 24, 23, 59), at(2026, 12, 25, 0, 1)), '昨日 23:59');
  assert.equal(formatReceived(at(2026, 12, 24, 0, 1), at(2026, 12, 25, 23, 59)), '昨日 0:01');
});

test('formatReceived：月末・年末・うるう日・夏時間を またいでも 日数が 合う', () => {
  assert.equal(formatReceived(at(2026, 12, 31, 20, 0), at(2027, 1, 1, 8, 0)), '昨日 20:00');
  assert.equal(formatReceived(at(2024, 2, 28, 12, 0), at(2024, 3, 1, 12, 0)), '2日前');
  assert.equal(formatReceived(at(2026, 3, 7, 23, 0), at(2026, 3, 9, 1, 0)), '2日前');
  assert.equal(formatReceived(at(2026, 10, 31, 1, 0), at(2026, 11, 2, 23, 0)), '2日前');
});

test(
  'formatReceived：端末の時計が 少し おくれていても「-1日前」に しない',
  { todo: '見つけたバグ：受け取り日時（サーバーの時刻）が 端末の 日付より 先だと「-1日前」と 出る。0時の 前後は 数分の ずれで 起きる' },
  () => {
    assert.doesNotMatch(formatReceived(at(2026, 12, 26, 0, 1), at(2026, 12, 25, 23, 59)), /-/);
  },
);

test('ageOn：誕生日の 前の日・当日・次の日', () => {
  const birthday = { year: 1947, month: 5, day: 3 };
  assert.equal(ageOn(birthday, at(2026, 5, 2, 23, 59)), 78);
  assert.equal(ageOn(birthday, at(2026, 5, 3, 0, 0)), 79);
  assert.equal(ageOn(birthday, at(2026, 5, 4)), 79);
  // 月だけ 前後する とき
  assert.equal(ageOn(birthday, at(2026, 4, 30)), 78);
  assert.equal(ageOn(birthday, at(2026, 6, 1)), 79);
});

test('ageOn：年末と 年始の 誕生日', () => {
  assert.equal(ageOn({ year: 1950, month: 12, day: 31 }, at(2026, 12, 30)), 75);
  assert.equal(ageOn({ year: 1950, month: 12, day: 31 }, at(2026, 12, 31)), 76);
  assert.equal(ageOn({ year: 1950, month: 1, day: 1 }, at(2025, 12, 31)), 75);
  assert.equal(ageOn({ year: 1950, month: 1, day: 1 }, at(2026, 1, 1)), 76);
});

test('ageOn：2月29日 生まれは、平年は 3月1日に 年が ふえる', () => {
  const birthday = { year: 1948, month: 2, day: 29 };
  assert.equal(ageOn(birthday, at(2026, 2, 28)), 77);
  assert.equal(ageOn(birthday, at(2026, 3, 1)), 78);
  assert.equal(ageOn(birthday, at(2028, 2, 28)), 79);
  assert.equal(ageOn(birthday, at(2028, 2, 29)), 80);
});

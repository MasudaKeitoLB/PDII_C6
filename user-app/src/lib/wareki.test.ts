// 和暦（元号）と 月の日数の テスト（npm test）。誕生日の「年」は 和暦と 西暦を ならべて 見せる（U-02）

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { daysInMonth, eraOfDate, eraOfYear } from './wareki.ts';

test('eraOfDate：改元の 前の日と 当日で 元号が かわる', () => {
  const cases: [number, number, number, string][] = [
    [1912, 7, 29, '明治45年'],
    [1912, 7, 30, '大正元年'],
    [1926, 12, 24, '大正15年'],
    [1926, 12, 25, '昭和元年'],
    [1989, 1, 7, '昭和64年'],
    [1989, 1, 8, '平成元年'],
    [2019, 4, 30, '平成31年'],
    [2019, 5, 1, '令和元年'],
  ];
  for (const [y, m, d, era] of cases) assert.equal(eraOfDate(y, m, d), era, `${y}年${m}月${d}日`);
});

test('eraOfDate：元年の 次の年は 2年。利用者の 誕生日で よく使う年', () => {
  assert.equal(eraOfDate(1927, 1, 1), '昭和2年');
  assert.equal(eraOfDate(2020, 1, 1), '令和2年');
  assert.equal(eraOfDate(1920, 4, 1), '大正9年');
  assert.equal(eraOfDate(1947, 5, 3), '昭和22年');
  assert.equal(eraOfDate(1938, 2, 11), '昭和13年');
  assert.equal(eraOfDate(2016, 12, 31), '平成28年');
});

test('eraOfYear：元号が かわった年は 両方を ならべる', () => {
  assert.equal(eraOfYear(1912), '明治45年・大正元年');
  assert.equal(eraOfYear(1926), '大正15年・昭和元年');
  assert.equal(eraOfYear(1989), '昭和64年・平成元年');
  assert.equal(eraOfYear(2019), '平成31年・令和元年');
});

test('eraOfYear：かわらなかった年は 1つだけ', () => {
  assert.equal(eraOfYear(1920), '大正9年');
  assert.equal(eraOfYear(1950), '昭和25年');
  assert.equal(eraOfYear(1990), '平成2年');
});

test('eraOfYear：月と日が そろえば 1つに しぼる。片方だけなら 両方の まま', () => {
  assert.equal(eraOfYear(1989, 1, 7), '昭和64年');
  assert.equal(eraOfYear(1989, 1, 8), '平成元年');
  assert.equal(eraOfYear(1989, 1), '昭和64年・平成元年');
  assert.equal(eraOfYear(1989, undefined, 8), '昭和64年・平成元年');
});

test('daysInMonth：月ごとの 日数', () => {
  const expected = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  expected.forEach((days, i) => assert.equal(daysInMonth(2026, i + 1), days, `${i + 1}月`));
});

test('daysInMonth：うるう年の 2月は 29日（4年ごと。100年では 休み、400年では ある）', () => {
  assert.equal(daysInMonth(1948, 2), 29);
  assert.equal(daysInMonth(2024, 2), 29);
  assert.equal(daysInMonth(2025, 2), 28);
  assert.equal(daysInMonth(1900, 2), 28);
  assert.equal(daysInMonth(2000, 2), 29);
});

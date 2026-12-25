// 歩幅・移動距離（M-04）・消費カロリー（M-05）の テスト（npm test）。期待する数は Figma の 画面の 数

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayKey } from './dates.ts';
import { caloriesKcal, distanceKm, formatKcal, formatKm, formatSteps, strideCm, walkingMinutes } from './health.ts';
import { buildSampleUsers } from './sampleData.ts';

const close = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);

test('strideCm：身長 × 0.37 を 整数の cm に する', () => {
  assert.equal(strideCm(152), 56);
  assert.equal(strideCm(145), 54);
  assert.equal(strideCm(170), 63);
  assert.equal(strideCm(100), 37);
});

test('distanceKm：歩数 × 歩幅（km）', () => {
  close(distanceKm(3210, 152), 1.7976);
  close(distanceKm(10_000, 100), 3.7);
  assert.equal(distanceKm(0, 152), 0);
});

test('caloriesKcal：体重50kgで 3,210歩 は 約100kcal（Figma）。歩数と 体重に 比例する', () => {
  assert.equal(formatKcal(caloriesKcal(3210, 50)), '100');
  close(caloriesKcal(1000, 50), 31);
  close(caloriesKcal(2000, 50), 62);
  close(caloriesKcal(1000, 100), 62);
  assert.equal(caloriesKcal(0, 50), 0);
});

test('Figma の R-02：山田 花子さんの 30日分は 平均 4,202歩・70.6km・3,908kcal', () => {
  const today = new Date(2026, 11, 25, 11, 0);
  const yamada = buildSampleUsers(today).find((u) => u.id === 's-yamada');
  assert.ok(yamada);
  const total = Object.values(yamada.days).reduce((a, b) => a + b, 0);
  assert.equal(Object.keys(yamada.days).length, 30);
  assert.equal(yamada.days[dayKey(today)], 3210);
  assert.equal(formatSteps(total / 30), '4,202');
  assert.equal(formatKm(distanceKm(total, yamada.heightCm)), '70.6');
  assert.equal(formatKcal(caloriesKcal(total, yamada.weightKg)), '3,908');
});

test('walkingMinutes：1分に 100歩', () => {
  assert.equal(walkingMinutes(5000), 50);
  assert.equal(walkingMinutes(150), 1.5);
});

test('formatSteps：四捨五入して 3けたごとに 区切る', () => {
  assert.equal(formatSteps(0), '0');
  assert.equal(formatSteps(999.4), '999');
  assert.equal(formatSteps(999.5), '1,000');
  assert.equal(formatSteps(126_060), '126,060');
});

test('formatKm は 小数1けた、formatKcal は 整数', () => {
  assert.equal(formatKm(0), '0.0');
  assert.equal(formatKm(1.7976), '1.8');
  assert.equal(formatKm(12), '12.0');
  assert.equal(formatKcal(99.51), '100');
  assert.equal(formatKcal(99.4), '99');
  assert.equal(formatKcal(1234.5), '1,235');
});

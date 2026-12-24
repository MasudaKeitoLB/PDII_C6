// 画面の 上限と、サーバー（SQL）の 決まりを 照らし合わせる。どちらかだけを かえたら 落ちる

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as limits from './limits.ts';

const DIR = new URL('../../supabase/migrations/', import.meta.url);
const SQL = readdirSync(DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => readFileSync(new URL(f, DIR), 'utf8'))
  .join('\n');

/** SQL の「between A and B」を ぜんぶ 拾い、いちばん せまい 範囲を 返す */
function range(before: RegExp): { min: number; max: number } {
  const found = [...SQL.matchAll(new RegExp(`${before.source}\\s+between\\s+(\\d+)\\s+and\\s+(\\d+)`, 'g'))];
  assert.ok(found.length >= 1, `SQL に 決まりが 見つからない：${before}`);
  return { min: Math.max(...found.map((m) => Number(m[1]))), max: Math.min(...found.map((m) => Number(m[2]))) };
}

test('お名前の 上限は サーバーと 同じ', () => {
  // 表の check（利用者の表）と 登録の 関数の 確かめ
  assert.equal(range(/btrim\(p ->> 'name'\)\)/).max, limits.NAME_MAX_LENGTH);
  assert.equal(range(/name text not null check \(char_length\(name\)/).max, limits.NAME_MAX_LENGTH);
});

test('呼び名・身長・体重・目標は サーバーの 範囲の 中に おさまる', () => {
  const nickname = range(/char_length\(nickname\)/);
  assert.ok(limits.NICKNAME_MAX_LENGTH <= nickname.max);
  const height = range(/height_cm/);
  assert.ok(height.min <= limits.HEIGHT_MIN_CM && limits.HEIGHT_MAX_CM <= height.max);
  const weight = range(/weight_kg/);
  assert.ok(weight.min <= limits.WEIGHT_MIN_KG && limits.WEIGHT_MAX_KG <= weight.max);
  for (const goal of [range(/daily_goal_steps/), range(/'dailyGoalSteps'\)::integer/), range(/p_goal not/)]) {
    assert.ok(goal.min <= limits.GOAL_MIN && limits.GOAL_MAX <= goal.max);
  }
});

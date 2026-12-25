// 歩数の精度を 確かめる画面（T-01・チーム用）の 記録の形。端末に 残した ものを 読むとき、こわれた 行を 除くために 使う。

import type { BrowserName } from './platform.ts';
import type { MotionOs } from './stepDetector.ts';

export type VariantId = 'A' | 'B' | 'C';
export type Counts = Record<VariantId, number>;
export type Carry = 'hand' | 'pocket' | 'bag';

export interface Trial {
  at: string;
  carry: Carry;
  actual: number;
  counts: Counts;
  /** 測った端末（Android版から。前の記録には ない） */
  env?: { os: MotionOs; browser: BrowserName; rate: number | null };
}

// 種類を ふやしたとき ここが 型の エラーに なるように、名前を ぜんぶ 書く
const CARRIES: Record<Carry, true> = { hand: true, pocket: true, bag: true };
const OSES: Record<MotionOs, true> = { ios: true, android: true, other: true };
const BROWSERS: Record<BrowserName, true> = { samsung: true, firefox: true, edge: true, chrome: true, safari: true, other: true };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isKey = (table: object, v: unknown) => typeof v === 'string' && Object.prototype.hasOwnProperty.call(table, v);

function isEnv(v: unknown): boolean {
  return isObject(v) && isKey(OSES, v.os) && isKey(BROWSERS, v.browser) && (v.rate === null || isCount(v.rate));
}

export function isTrial(v: unknown): v is Trial {
  if (!isObject(v) || !isObject(v.counts)) return false;
  const counts = v.counts;
  return (
    typeof v.at === 'string' &&
    !Number.isNaN(Date.parse(v.at)) &&
    isKey(CARRIES, v.carry) &&
    isCount(v.actual) &&
    v.actual > 0 &&
    (['A', 'B', 'C'] as const).every((id) => isCount(counts[id])) &&
    (v.env === undefined || isEnv(v.env))
  );
}

// 歩く力の 記録（S-13）の 形と 決まり。サーバーの 20261226120000_hoho_walktest.sql と 同じ 決まり。
// 良い・悪いの 判定や 病気の 話は しない（判断は 専門の人が する）。画面には 秒数と 前との ちがいだけを 出す。
// このファイルは React・保存・通信を 知らない（node --test で そのまま 読む）。

import { cleanText, isDay } from './content.ts';

export interface WalkTestKind {
  id: string;
  /** 利用者に 見せる 名前と 説明 */
  label: string;
  note: string;
  /** 入力の 画面の 名前（短く） */
  short: string;
  maxSeconds: number;
}

/** はかり方の 種類（案。どの 方法に するかは 未決：RDD 16章）。足すときは SQL の hoho.walk_test_kinds にも 1行 足す */
export const WALK_TEST_KINDS: readonly WalkTestKind[] = [
  { id: 'walk-5m', label: '5メートルを 歩く', note: 'まっすぐ 5メートル 歩くのに かかった 時間', short: '5メートルを 歩いた 秒数', maxSeconds: 300 },
  { id: 'up-and-go', label: '立って 回って 座る', note: 'いすから 立ち、3メートル先を 回って 座るまでの 時間', short: '立って 3メートル先を 回って 座る 秒数', maxSeconds: 300 },
  { id: 'one-leg', label: '片足で 立つ', note: '片足で 立っていた 時間', short: '片足で 立てた 秒数', maxSeconds: 300 },
];

export const WALK_NOTE_MAX = 60;

export interface WalkTest {
  id: string;
  /** はかった 日（YYYY-MM-DD） */
  testedOn: string;
  /** 種類の id → 秒数（0.1秒まで） */
  results: Record<string, number>;
  note: string;
}
/** スタッフの 画面で 使う 分（直すときの 番号と、さいごに 入れた人） */
export interface StaffWalkTest extends WalkTest {
  rev: number;
  by: string;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** 0.1秒まで・0.1秒 以上・上限まで */
export const isSeconds = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && Math.round(v * 10) / 10 === v && v >= 0.1 && v <= max;

export function parseWalkTest(raw: unknown): WalkTest | null {
  if (!isObject(raw) || typeof raw.id !== 'string' || !isDay(raw.testedOn) || !isObject(raw.results)) return null;
  // 知らない 種類（あとの版で 足した もの）は 出さない
  const results = Object.fromEntries(WALK_TEST_KINDS.flatMap((k) => (isSeconds((raw.results as Record<string, unknown>)[k.id], k.maxSeconds) ? [[k.id, (raw.results as Record<string, number>)[k.id]]] : [])));
  return { id: raw.id, testedOn: raw.testedOn, results, note: typeof raw.note === 'string' ? raw.note : '' };
}
export function parseStaffWalkTest(raw: unknown): StaffWalkTest | null {
  const t = parseWalkTest(raw);
  const r = raw as Record<string, unknown>;
  return t && Number.isInteger(r.rev) ? { ...t, rev: r.rev as number, by: typeof r.by === 'string' ? r.by : '' } : null;
}
export const parseList = <T>(raw: unknown, read: (v: unknown) => T | null): T[] => (Array.isArray(raw) ? raw.map(read).filter((t): t is T => t !== null) : []);

/** 新しい 日の 順（同じ 日は 前の 並びの まま） */
export const newestFirst = <T extends WalkTest>(list: readonly T[]): T[] => [...list].sort((a, b) => (a.testedOn < b.testedOn ? 1 : a.testedOn > b.testedOn ? -1 : 0));

/** 1つの 種類の 移り変わり（新しい順） */
export function historyOf(list: readonly WalkTest[], kindId: string): { id: string; testedOn: string; seconds: number; note: string }[] {
  return newestFirst(list).flatMap((t) => (kindId in t.results ? [{ id: t.id, testedOn: t.testedOn, seconds: t.results[kindId], note: t.note }] : []));
}

export const formatSeconds = (s: number): string => `${s.toFixed(1)}秒`;

/** 前の 記録との ちがい。良い・悪いは 言わない */
export function changeText(now: number, before: number): string {
  const diff = Math.round((now - before) * 10) / 10;
  if (diff === 0) return '前と 同じ';
  return `前より ${formatSeconds(Math.abs(diff))} ${diff > 0 ? '長い' : '短い'}`;
}

/** 日付。年が ちがうときだけ 年も 出す */
export function dayText(day: string, today: string): string {
  const text = `${Number(day.slice(5, 7))}月${Number(day.slice(8, 10))}日`;
  return day.slice(0, 4) === today.slice(0, 4) ? text : `${day.slice(0, 4)}年 ${text}`;
}

// ---------- 入力 ----------

export interface WalkTestForm {
  testedOn: string;
  /** 種類の id → 入れた 文字 */
  seconds: Record<string, string>;
  note: string;
}
export type WalkTestInput = Pick<WalkTest, 'testedOn' | 'results' | 'note'>;

export const emptyForm = (today: string): WalkTestForm => ({ testedOn: today, seconds: {}, note: '' });
export const formOf = (t: WalkTest): WalkTestForm => ({ testedOn: t.testedOn, seconds: Object.fromEntries(Object.entries(t.results).map(([k, v]) => [k, String(v)])), note: t.note });

/** 入れた 文字を 確かめる。はからなかった 種類は 空の ままで よい */
export function readForm(form: WalkTestForm, today: string): { ok: true; input: WalkTestInput } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  if (!isDay(form.testedOn)) errors.testedOn = '日付を 入れてください';
  else if (form.testedOn > today) errors.testedOn = '今日までの 日付を 入れてください';
  const results: Record<string, number> = {};
  for (const k of WALK_TEST_KINDS) {
    const text = (form.seconds[k.id] ?? '').normalize('NFKC').replace(/\s/g, '');
    if (text === '') continue;
    const value = /^\d{1,4}(\.\d+)?$/.test(text) ? Number(text) : NaN;
    if (isSeconds(value, k.maxSeconds)) results[k.id] = value;
    else errors[k.id] = `0.1から ${k.maxSeconds}までの 数を、小数は 1けたまで 入れてください`;
  }
  if (Object.keys(results).length === 0 && !WALK_TEST_KINDS.some((k) => errors[k.id])) errors.results = '1つは 秒数を 入れてください';
  const note = cleanText(form.note, 0, WALK_NOTE_MAX);
  if (note === null) errors.note = `${WALK_NOTE_MAX}文字までの 1行で 入れてください`;
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, input: { testedOn: form.testedOn, results, note: note ?? '' } };
}

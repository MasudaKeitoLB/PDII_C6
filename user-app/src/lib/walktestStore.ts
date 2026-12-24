// 歩く力の 記録（S-13）の 出し入れ。サーバーに つながる 設定では RPC、つながらない 設定と サンプルの人は 端末の中の 見本。
// 体の 記録なので、サーバーから もらった ものは この端末に 保存しない（画面を 開いている 間だけ）。

import { callAdminRpc } from './adminServer.ts';
import { canSeeUser } from './admin.ts';
import { addDays, dayKey, now } from './dates.ts';
import { callRpc } from './server.ts';
import { serverConfig } from './serverConfig.ts';
import { readJson, removeKey, writeJson } from './storage.ts';
import { findUser, onReset } from './store.ts';
import { getAccount } from './syncQueue.ts';
import type { AdminAccount } from './types.ts';
import { newestFirst, parseList, parseStaffWalkTest, parseWalkTest, type StaffWalkTest, type WalkTest, type WalkTestInput } from './walktest.ts';

const DEMO_KEY = 'hoho.walktest.demo.v1';
type DemoData = Record<string, StaffWalkTest[]>;

/** 見本：山田 花子さんの 3回分。秒数は 上がったり 下がったり する（よくなる 話に しない） */
function sampleTests(): DemoData {
  const at = (daysAgo: number) => dayKey(addDays(now(), -daysAgo));
  const make = (n: number, daysAgo: number, results: Record<string, number>, note: string): StaffWalkTest => ({ id: `00000000-0000-4000-c000-${String(n).padStart(12, '0')}`, testedOn: at(daysAgo), results, note, rev: 1, by: '田村 美咲' });
  return {
    's-yamada': [
      make(3, 12, { 'walk-5m': 6.2, 'up-and-go': 11.4, 'one-leg': 9.5 }, 'つえを 使って 歩きました'),
      make(2, 43, { 'walk-5m': 6.8, 'up-and-go': 11.1 }, ''),
      make(1, 75, { 'walk-5m': 6.5, 'up-and-go': 12.3, 'one-leg': 8 }, 'はじめての 記録です'),
    ],
  };
}

let demo: DemoData | null = null;
function getDemo(): DemoData {
  if (demo) return demo;
  const saved = readJson<unknown>(DEMO_KEY, null);
  demo =
    typeof saved === 'object' && saved !== null
      ? Object.fromEntries(Object.entries(saved).map(([id, list]) => [id, parseList(list, parseStaffWalkTest)]))
      : sampleTests();
  return demo;
}
function saveDemo(userId: string, list: StaffWalkTest[]): void {
  demo = { ...getDemo(), [userId]: list };
  writeJson(DEMO_KEY, demo);
}
onReset(() => {
  removeKey(DEMO_KEY);
  demo = null;
});

// ---------- 利用者 ----------

/** 自分の 記録（新しい順） */
export async function fetchMyWalkTests(userId: string): Promise<{ status: 'ok' | 'offline'; tests: WalkTest[] }> {
  if (serverConfig.status !== 'on' || findUser(userId)?.sample === true) return { status: 'ok', tests: newestFirst(getDemo()[userId] ?? []) };
  const token = getAccount(userId)?.token;
  const res = token ? await callRpc<Record<string, unknown> | null>('hoho_walktest_mine', { p_token: token }) : null;
  if (!res?.ok || res.data?.status !== 'ok') return { status: 'offline', tests: [] };
  return { status: 'ok', tests: newestFirst(parseList(res.data.tests, parseWalkTest)) };
}

// ---------- 施設の スタッフ ----------

export type StaffStatus = 'ok' | 'forbidden' | 'invalid' | 'changed' | 'too_many' | 'invalid_token' | 'offline';
const STATUSES: readonly string[] = ['forbidden', 'invalid', 'changed', 'too_many', 'invalid_token'];
const failure = (status: string): StaffStatus => (STATUSES.includes(status) ? (status as StaffStatus) : 'offline');

/** 見本の データで、この人の 記録を あつかえるか（サーバーの hoho.walktest_check と 同じ） */
function allowed(account: AdminAccount, userId: string): boolean {
  const user = findUser(userId);
  return account.role === 'staff' && user !== null && canSeeUser(account, user);
}

export async function fetchStaffWalkTests(account: AdminAccount, userId: string): Promise<{ status: StaffStatus; tests: StaffWalkTest[] }> {
  if (serverConfig.status !== 'on') return allowed(account, userId) ? { status: 'ok', tests: newestFirst(getDemo()[userId] ?? []) } : { status: 'forbidden', tests: [] };
  const reply = await callAdminRpc('hoho_walktest_staff_list', { p_user_id: userId });
  if (reply.status !== 'ok') return { status: failure(reply.status), tests: [] };
  return { status: 'ok', tests: newestFirst(parseList(reply.tests, parseStaffWalkTest)) };
}

/** 記録を 入れる（rev が 0）・直す（rev が 開いたときの 番号）。同じ 中身を もう一度 送っても 1件の まま */
export async function saveWalkTest(account: AdminAccount, userId: string, id: string, rev: number, input: WalkTestInput): Promise<StaffStatus> {
  if (serverConfig.status === 'on') {
    const reply = await callAdminRpc('hoho_walktest_staff_save', { p_user_id: userId, p_id: id, p_rev: rev, p_tested_on: input.testedOn, p_results: input.results, p_note: input.note });
    return reply.status === 'ok' ? 'ok' : failure(reply.status);
  }
  if (!allowed(account, userId)) return 'forbidden';
  const list = getDemo()[userId] ?? [];
  const known = list.find((t) => t.id === id);
  if ((known?.rev ?? 0) !== rev) return 'changed';
  const next: StaffWalkTest = { id, ...input, rev: rev + 1, by: account.name };
  saveDemo(userId, known ? list.map((t) => (t.id === id ? next : t)) : [next, ...list]);
  return 'ok';
}

/** まちがえて 入れた 記録を 取り消す */
export async function removeWalkTest(account: AdminAccount, userId: string, id: string, rev: number): Promise<StaffStatus> {
  if (serverConfig.status === 'on') {
    const reply = await callAdminRpc('hoho_walktest_staff_remove', { p_user_id: userId, p_id: id, p_rev: rev });
    return reply.status === 'ok' ? 'ok' : failure(reply.status);
  }
  if (!allowed(account, userId)) return 'forbidden';
  const list = getDemo()[userId] ?? [];
  if (list.find((t) => t.id === id)?.rev !== rev) return 'changed';
  saveDemo(userId, list.filter((t) => t.id !== id));
  return 'ok';
}

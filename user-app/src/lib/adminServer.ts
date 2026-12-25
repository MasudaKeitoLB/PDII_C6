// 管理者画面の サーバー（Supabase）連携（タスク2・タスク3）。
// ブラウザにも React の画面状態にも 頼らない純粋なパース処理を含み、node --test で単体テストできる。

import { useSyncExternalStore } from 'react';
import { callRpc } from './server.ts';
import { serverConfig } from './serverConfig.ts';
import { removeKey } from './storage.ts';
import type { AdminAccount } from './types.ts';

const ADMIN_SESSION_KEY = 'hoho.admin.session.v1';
export const ADMIN_ENTRY_CODE = '1507';

/** ログイン画面（お名前）で 管理者ログインへ進む 入口コードか */
export function isAdminEntryCode(input: string): boolean {
  return input.normalize('NFKC').replace(/\s+/g, '') === ADMIN_ENTRY_CODE;
}

interface StoredAdminSession {
  token: string;
  account: AdminAccount;
}

const listeners = new Set<() => void>();
let cachedSession: StoredAdminSession | null | undefined;

function isValidToken(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

/**
 * 管理者のログインは、この タブを 閉じると 消える所（sessionStorage）だけに 置く。
 * 施設の みんなで使う パソコンに ログインが 残らないようにするため（H-05）。使えないときは メモリ（cachedSession）だけで 動く
 */
function readStored(): unknown {
  // 前の版は localStorage に 残していた。見つけたら 消す（取りこまない。もう一度 ログインしてもらう）
  removeKey(ADMIN_SESSION_KEY);
  try {
    return JSON.parse(window.sessionStorage.getItem(ADMIN_SESSION_KEY) ?? 'null');
  } catch {
    return null;
  }
}

function writeStored(session: StoredAdminSession | null): void {
  try {
    if (session) window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(session));
    else window.sessionStorage.removeItem(ADMIN_SESSION_KEY);
  } catch {
    // 保存できない環境でも、このページを 開いている間は 使える
  }
}

function readSession(): StoredAdminSession | null {
  if (cachedSession !== undefined) return cachedSession;
  const raw = readStored();
  if (typeof raw === 'object' && raw !== null) {
    const r = raw as Record<string, unknown>;
    const account = parseAdminAccount(r.account);
    if (isValidToken(r.token) && account) {
      cachedSession = { token: r.token, account };
      return cachedSession;
    }
  }
  cachedSession = null;
  return null;
}

function writeSession(session: StoredAdminSession | null): void {
  cachedSession = session;
  writeStored(session);
  if (!session) removeKey(ADMIN_SESSION_KEY);
  listeners.forEach((l) => l());
}

function subscribeSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** サーバー接続モードで いまログインしている管理者アカウント */
export function useServerAdmin(): AdminAccount | null {
  return useSyncExternalStore(subscribeSession, () => readSession()?.account ?? null);
}

export function getServerAdmin(): AdminAccount | null {
  return readSession()?.account ?? null;
}

export function clearServerAdminSession(): void {
  writeSession(null);
}

// ---------- サーバーの返事の検証 ----------

export function parseAdminAccount(raw: unknown): AdminAccount | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (
    typeof r.id !== 'string' ||
    r.id === '' ||
    typeof r.name !== 'string' ||
    r.name === '' ||
    (r.role !== 'staff' && r.role !== 'careManager' && r.role !== 'operator') ||
    typeof r.organization !== 'string' ||
    typeof r.facilityId !== 'string'
  ) {
    return null;
  }
  return {
    id: r.id,
    name: r.name,
    role: r.role,
    organization: r.organization,
    facilityId: r.facilityId,
  };
}

/**
 * サーバーが 管理者に 見せる 利用者（M-03）。生年月日・性別・身長・体重は サーバーが 返さないので、ここにも ない。
 * 距離と カロリーは サーバーが 計算した 数（画面に 出す けたに 丸めてある）を そのまま 出す
 */
export interface AdminServerUser {
  id: string;
  name: string;
  kana: string | null;
  nickname: string;
  age: number;
  careLevel: string | null;
  dailyGoalSteps: number;
  facilityId: string;
  careManagerId: string | null;
  careManagerName: string | null;
  /** 日ごとの歩数（日付 YYYY-MM-DD → 歩数） */
  days: Record<string, number>;
  /** 日ごとの 歩いた距離と 消費カロリー */
  metrics: Record<string, DayMetrics>;
  /** その日の 目標歩数（M-09）。一覧では 空 */
  dayGoals: Record<string, number>;
  lastSyncAt: string | null;
  registeredAt: string;
}

export interface DayMetrics {
  distanceKm: number;
  kcal: number;
}

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** 日本の日付（YYYY-MM-DD）。サーバーの「今日」と 同じ 分けかた。パソコンの 時間帯の 設定に よらない */
export function japanDayKey(at: Date): string {
  return new Date(at.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
}

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const textOrNull = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);

/** 日付 → 数 の表。形の おかしい 分だけ 捨てる */
function parseDays(raw: unknown): Record<string, number> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (DAY_KEY.test(key) && isCount(val)) out[key] = Math.floor(val);
  }
  return out;
}

function parseMetrics(raw: unknown): Record<string, DayMetrics> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const out: Record<string, DayMetrics> = {};
  for (const [key, val] of Object.entries(raw)) {
    const m = val as { distanceKm?: unknown; kcal?: unknown } | null;
    if (DAY_KEY.test(key) && isCount(m?.distanceKm) && isCount(m?.kcal)) out[key] = { distanceKm: m.distanceKm, kcal: m.kcal };
  }
  return out;
}

/** today：サーバーの「今日」（todayDistanceKm・todayKcal が どの日の 数か） */
export function parseAdminUser(raw: unknown, today: string): AdminServerUser | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (
    typeof r.id !== 'string' ||
    r.id === '' ||
    typeof r.name !== 'string' ||
    r.name === '' ||
    !isCount(r.age) ||
    !isCount(r.dailyGoalSteps) ||
    r.dailyGoalSteps <= 0
  ) {
    return null;
  }
  const date = (v: unknown) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null);

  return {
    id: r.id,
    name: r.name,
    kana: textOrNull(r.kana),
    // 呼び名は サーバーが 返さない。名前でさがす（matchesName）ために 名前を 入れておく
    nickname: r.name,
    age: Math.floor(r.age),
    careLevel: textOrNull(r.careLevel),
    dailyGoalSteps: Math.round(r.dailyGoalSteps),
    facilityId: typeof r.facilityId === 'string' ? r.facilityId : '',
    careManagerId: textOrNull(r.careManagerId),
    careManagerName: textOrNull(r.careManagerName),
    days: parseDays(r.days),
    metrics: { ...parseMetrics({ [today]: { distanceKm: r.todayDistanceKm, kcal: r.todayKcal } }), ...parseMetrics(r.dailyMetrics) },
    dayGoals: parseDays(r.dayGoals),
    lastSyncAt: date(r.lastSyncAt),
    registeredAt: date(r.registeredAt) ?? new Date(0).toISOString(),
  };
}

/** 返事の「いつの データか」と「今日」。today が ない（前の版の）サーバーでは、受け取った時刻の 日本の日付 */
function parseStamp(r: Record<string, unknown>): { fetchedAt: Date; today: string } | null {
  const ms = typeof r.fetchedAt === 'string' ? Date.parse(r.fetchedAt) : Number.NaN;
  if (r.status !== 'ok' || Number.isNaN(ms)) return null;
  const fetchedAt = new Date(ms);
  return { fetchedAt, today: typeof r.today === 'string' && DAY_KEY.test(r.today) ? r.today : japanDayKey(fetchedAt) };
}

/**
 * 一覧の返事。読めない人だけを のぞく。
 * ひとりも 読めないときは 返事の形が ちがう（サーバーの SQL と アプリの 版が ちがう）ので null。「だれもいない」と まちがえて 出さないため
 */
export function parseAdminListReply(raw: unknown): { fetchedAt: Date; today: string; users: AdminServerUser[] } | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const stamp = parseStamp(r);
  if (!stamp || !Array.isArray(r.users)) return null;
  const users = r.users.map((item) => parseAdminUser(item, stamp.today)).filter((u) => u !== null);
  if (users.length === 0 && r.users.length > 0) return null;
  return { ...stamp, users };
}

export function parseAdminDetailReply(raw: unknown): { fetchedAt: Date; today: string; user: AdminServerUser } | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const stamp = parseStamp(r);
  const user = stamp && parseAdminUser(r.user, stamp.today);
  return user ? { ...stamp, user } : null;
}

// ---------- RPC 呼び出し ----------

interface AdminRpcReply {
  status?: string;
  token?: unknown;
  account?: unknown;
  seconds?: unknown;
  dailyGoalSteps?: unknown;
  careManagers?: unknown;
}

/**
 * ほかの 機能（おだい・広告・特典の 登録、歩く力の 記録）の 関数を、いま ログインしている 管理者として 呼ぶ。
 * つながらない・返事が おかしいときは { status: 'offline' }。合言葉が 切れていたら ログアウトする
 */
export async function callAdminRpc(name: string, args: Record<string, unknown>): Promise<Record<string, unknown> & { status: string }> {
  const session = readSession();
  if (!session) return { status: 'invalid_token' };
  const res = await callRpc<Record<string, unknown> | null>(name, { p_token: session.token, ...args });
  if (!res.ok || typeof res.data?.status !== 'string') return { status: 'offline' };
  if (res.data.status === 'invalid_token') writeSession(null);
  return { ...res.data, status: res.data.status };
}

export type AdminLoginOutcome =
  | { status: 'ok'; account: AdminAccount }
  | { status: 'mismatch' }
  | { status: 'wait'; seconds: number }
  | { status: 'offline' };

export async function loginAdminOnServer(id: string, password: string): Promise<AdminLoginOutcome> {
  const res = await callRpc<AdminRpcReply>('hoho_admin_login', { p_id: id, p_password: password });
  if (!res.ok) return { status: 'offline' };
  if (res.data.status === 'wait') {
    return { status: 'wait', seconds: Math.max(1, Math.floor(Number(res.data.seconds)) || 60) };
  }
  if (res.data.status !== 'ok') return { status: 'mismatch' };
  const account = parseAdminAccount(res.data.account);
  if (!isValidToken(res.data.token) || !account) return { status: 'offline' };
  writeSession({ token: res.data.token, account });
  return { status: 'ok', account };
}

export async function restoreAdminSession(): Promise<void> {
  if (serverConfig.status !== 'on') return;
  const session = readSession();
  if (!session) return;
  const res = await callRpc<AdminRpcReply>('hoho_admin_me', { p_token: session.token });
  if (!res.ok) return;
  if (res.data.status === 'invalid_token') {
    writeSession(null);
    return;
  }
  if (res.data.status === 'ok') {
    const account = parseAdminAccount(res.data.account);
    if (account) writeSession({ token: session.token, account });
  }
}

export async function logoutAdminOnServer(): Promise<void> {
  const session = readSession();
  writeSession(null);
  if (!session || serverConfig.status !== 'on') return;
  await callRpc<AdminRpcReply>('hoho_admin_logout', { p_token: session.token });
}

export type AdminListOutcome =
  | { status: 'ok'; fetchedAt: Date; today: string; users: AdminServerUser[] }
  | { status: 'invalid_token' }
  | { status: 'offline' };

export async function fetchAdminUsers(): Promise<AdminListOutcome> {
  const session = readSession();
  if (!session) return { status: 'invalid_token' };
  const res = await callRpc<Record<string, unknown>>('hoho_admin_list_users', { p_token: session.token });
  if (!res.ok) return { status: 'offline' };
  if (res.data.status === 'invalid_token') {
    writeSession(null);
    return { status: 'invalid_token' };
  }
  const parsed = parseAdminListReply(res.data);
  if (!parsed) return { status: 'offline' };
  return { status: 'ok', ...parsed };
}

export type AdminDetailOutcome =
  | { status: 'ok'; fetchedAt: Date; today: string; user: AdminServerUser }
  | { status: 'forbidden' }
  | { status: 'invalid_token' }
  | { status: 'offline' };

export async function fetchAdminUserDetail(userId: string): Promise<AdminDetailOutcome> {
  const session = readSession();
  if (!session) return { status: 'invalid_token' };
  const res = await callRpc<Record<string, unknown>>('hoho_admin_get_user', { p_token: session.token, p_user_id: userId });
  if (!res.ok) return { status: 'offline' };
  if (res.data.status === 'invalid_token') {
    writeSession(null);
    return { status: 'invalid_token' };
  }
  if (res.data.status === 'forbidden') return { status: 'forbidden' };
  const parsed = parseAdminDetailReply(res.data);
  if (!parsed) return { status: 'offline' };
  return { status: 'ok', ...parsed };
}

export type AdminSetGoalOutcome =
  | { status: 'ok'; dailyGoalSteps: number }
  | { status: 'forbidden' }
  | { status: 'invalid' }
  | { status: 'invalid_token' }
  | { status: 'offline' };

export async function updateAdminUserGoal(userId: string, goal: number): Promise<AdminSetGoalOutcome> {
  const session = readSession();
  if (!session) return { status: 'invalid_token' };
  const res = await callRpc<AdminRpcReply>('hoho_admin_set_goal', { p_token: session.token, p_user_id: userId, p_goal: goal });
  if (!res.ok) return { status: 'offline' };
  if (res.data.status === 'invalid_token') {
    writeSession(null);
    return { status: 'invalid_token' };
  }
  if (res.data.status === 'forbidden') return { status: 'forbidden' };
  if (res.data.status === 'invalid') return { status: 'invalid' };
  if (res.data.status === 'ok') {
    const updated = Number(res.data.dailyGoalSteps);
    return { status: 'ok', dailyGoalSteps: Number.isFinite(updated) ? updated : goal };
  }
  return { status: 'offline' };
}

/** 担当に えらべる ケアマネージャー（同じ施設の いま使える アカウント） */
export interface CareManagerOption {
  id: string;
  name: string;
}

export type CareManagersOutcome =
  | { status: 'ok'; careManagers: CareManagerOption[] }
  | { status: 'forbidden' }
  | { status: 'invalid_token' }
  | { status: 'offline' };

/** 担当を えらぶための 一覧。施設のスタッフだけ（H-01） */
export async function fetchCareManagers(): Promise<CareManagersOutcome> {
  const session = readSession();
  if (!session) return { status: 'invalid_token' };
  const res = await callRpc<AdminRpcReply>('hoho_admin_list_care_managers', { p_token: session.token });
  if (!res.ok) return { status: 'offline' };
  if (res.data.status === 'invalid_token') {
    writeSession(null);
    return { status: 'invalid_token' };
  }
  if (res.data.status === 'forbidden') return { status: 'forbidden' };
  if (res.data.status !== 'ok' || !Array.isArray(res.data.careManagers)) return { status: 'offline' };
  const careManagers = res.data.careManagers.flatMap((raw: unknown) => {
    const r = raw as { id?: unknown; name?: unknown } | null;
    const id = textOrNull(r?.id);
    const name = textOrNull(r?.name);
    return id && name ? [{ id, name }] : [];
  });
  return { status: 'ok', careManagers };
}

/** 管理者が 登録する 利用者の情報。null は「なし」 */
export interface UserMeta {
  careManagerId: string | null;
  careLevel: string | null;
  kana: string | null;
}

export type UpdateUserMetaOutcome = { status: 'ok' | 'forbidden' | 'invalid' | 'invalid_token' | 'offline' };

/** 担当・介護レベル・よみがなを 変える。施設のスタッフだけ（H-01） */
export async function updateAdminUserMeta(userId: string, meta: UserMeta): Promise<UpdateUserMetaOutcome> {
  const session = readSession();
  if (!session) return { status: 'invalid_token' };
  const res = await callRpc<AdminRpcReply>('hoho_admin_update_user_meta', {
    p_token: session.token,
    p_user_id: userId,
    p_care_manager_id: meta.careManagerId,
    p_care_level: meta.careLevel,
    p_kana: meta.kana,
  });
  if (!res.ok) return { status: 'offline' };
  const { status } = res.data;
  if (status === 'invalid_token') writeSession(null);
  return { status: status === 'ok' || status === 'forbidden' || status === 'invalid' || status === 'invalid_token' ? status : 'offline' };
}

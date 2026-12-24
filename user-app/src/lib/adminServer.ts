// 管理者画面の サーバー（Supabase）連携（タスク2・タスク3）。
// ブラウザにも React の画面状態にも 頼らない純粋なパース処理を含み、node --test で単体テストできる。

import { useSyncExternalStore } from 'react';
import { newGame } from './game.ts';
import { callRpc } from './server.ts';
import { serverConfig } from './serverConfig.ts';
import { readJson, removeKey, writeJson } from './storage.ts';
import type { AdminAccount, AppUser, CompleteBirthday, Gender } from './types.ts';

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

function readSession(): StoredAdminSession | null {
  if (cachedSession !== undefined) return cachedSession;
  const raw = readJson<unknown>(ADMIN_SESSION_KEY, null);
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
  if (session) writeJson(ADMIN_SESSION_KEY, session);
  else removeKey(ADMIN_SESSION_KEY);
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

function parseBirthday(raw: unknown): CompleteBirthday | null {
  if (typeof raw !== 'string') return null;
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(year, month - 1, day);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
  return { year, month, day };
}

function parseDays(raw: unknown): Record<string, number> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(key) && typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      out[key] = Math.floor(val);
    }
  }
  return out;
}

function isGender(v: unknown): v is Gender {
  return v === 'female' || v === 'male' || v === 'unanswered';
}

export function parseAdminUser(raw: unknown): AppUser | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const birthday = parseBirthday(r.birthday);
  const heightCm = Number(r.heightCm);
  const weightKg = Number(r.weightKg);
  const dailyGoalSteps = Number(r.dailyGoalSteps);
  if (
    typeof r.id !== 'string' ||
    r.id === '' ||
    typeof r.name !== 'string' ||
    r.name === '' ||
    !birthday ||
    !isGender(r.gender) ||
    !Number.isFinite(heightCm) ||
    heightCm <= 0 ||
    !Number.isFinite(weightKg) ||
    weightKg <= 0 ||
    !Number.isFinite(dailyGoalSteps) ||
    dailyGoalSteps <= 0
  ) {
    return null;
  }

  const lastSyncAt = typeof r.lastSyncAt === 'string' && !Number.isNaN(Date.parse(r.lastSyncAt)) ? r.lastSyncAt : null;
  const registeredAt = typeof r.registeredAt === 'string' && !Number.isNaN(Date.parse(r.registeredAt)) ? r.registeredAt : new Date(0).toISOString();

  return {
    id: r.id,
    name: r.name,
    kana: typeof r.kana === 'string' && r.kana.trim() !== '' ? r.kana : null,
    birthday,
    letter: null,
    nickname: typeof r.nickname === 'string' && r.nickname !== '' ? r.nickname : r.name,
    gender: r.gender,
    heightCm,
    weightKg,
    dailyGoalSteps: Math.round(dailyGoalSteps),
    careLevel: typeof r.careLevel === 'string' && r.careLevel.trim() !== '' ? r.careLevel : null,
    facilityId: typeof r.facilityId === 'string' ? r.facilityId : '',
    careManagerId: typeof r.careManagerId === 'string' && r.careManagerId !== '' ? r.careManagerId : null,
    careManagerName: typeof r.careManagerName === 'string' && r.careManagerName.trim() !== '' ? r.careManagerName : null,
    shares: {
      facility: { agreed: true, changedAt: registeredAt },
      careManager: { agreed: true, changedAt: registeredAt },
    },
    textSize: 'normal',
    days: parseDays(r.days),
    lastSyncAt,
    game: newGame(0),
    registeredAt,
    sample: false,
  };
}

function parseDate(raw: unknown): Date | null {
  if (typeof raw !== 'string') return null;
  const ms = Date.parse(raw);
  return Number.isNaN(ms) ? null : new Date(ms);
}

export function parseAdminListReply(raw: unknown): { fetchedAt: Date; users: AppUser[] } | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (r.status !== 'ok' || !Array.isArray(r.users)) return null;
  const fetchedAt = parseDate(r.fetchedAt);
  if (!fetchedAt) return null;
  const users: AppUser[] = [];
  for (const item of r.users) {
    const user = parseAdminUser(item);
    if (user) users.push(user);
  }
  return { fetchedAt, users };
}

export function parseAdminDetailReply(raw: unknown): { fetchedAt: Date; user: AppUser } | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (r.status !== 'ok') return null;
  const fetchedAt = parseDate(r.fetchedAt);
  const user = parseAdminUser(r.user);
  if (!fetchedAt || !user) return null;
  return { fetchedAt, user };
}

// ---------- RPC 呼び出し ----------

interface AdminRpcReply {
  status?: string;
  token?: unknown;
  account?: unknown;
  seconds?: unknown;
  dailyGoalSteps?: unknown;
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
  | { status: 'ok'; fetchedAt: Date; users: AppUser[] }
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
  return { status: 'ok', fetchedAt: parsed.fetchedAt, users: parsed.users };
}

export type AdminDetailOutcome =
  | { status: 'ok'; fetchedAt: Date; user: AppUser }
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
  return { status: 'ok', fetchedAt: parsed.fetchedAt, user: parsed.user };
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

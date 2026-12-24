// サーバーに まだ送っていない変更と、端末ごとの合言葉（トークン）を ブラウザに 持っておく（設計の3章）。
// 保存先は hoho.sync.v1。利用者の記録（hoho.v2）とは 別に持つので、こちらを消しても 記録は 残る。
//
// - 値の出し入れだけ。通信は sync.ts が する（ここは store.ts からも 呼ばれるので、sync.ts は 読みこまない）
// - 利用者ごとに 合言葉（token）を 1つ持つ。サーバーには そのハッシュだけが 残る
// - サンプルの利用者・ID が UUID でない古い利用者は 追いかけない（ブラウザの中だけで 動く）

import { newToken, newUuid } from './ids.ts';
import { ackItems, upsertItem, type ChangeBody, type OutboxItem } from './outbox.ts';
import { readJson, removeKey, writeJson } from './storage.ts';
import { toRegisterPayload, toWireGame, toWireProfilePatch, type RegisterPayload } from './syncMerge.ts';
import type { AppUser, ShareTarget } from './types.ts';

const KEY = 'hoho.sync.v1';

/** active：送れる／invalid：サーバーが 合言葉を 知らない（入りなおしが いる）／rejected：サーバーが 登録を 受けなかった */
export type AccountState = 'active' | 'invalid' | 'rejected';

export interface Account {
  token: string;
  /** サーバーへの 登録が すんだか */
  registered: boolean;
  /** 登録が すむまで 持っておく 送る中身 */
  register: RegisterPayload | null;
  state: AccountState;
  /** ログアウトした人：残りを 送りおえたら、合言葉を 失効させて この端末から 消す（C-03） */
  leaving: boolean;
}

export interface SyncData {
  v: 1;
  deviceId: string;
  accounts: Record<string, Account>;
  outbox: OutboxItem[];
  /** 利用者ごと・日ごとの「この端末で 歩いた分」（サーバーには 端末ごとの 合計を送り、サーバーが 端末をまたいで 足す） */
  localDays: Record<string, Record<string, number>>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

const DAY_MAX = 100_000;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function fresh(): SyncData {
  return { v: 1, deviceId: newUuid(), accounts: {}, outbox: [], localDays: {} };
}

function sanitize(raw: unknown): SyncData {
  if (!isObject(raw) || raw.v !== 1 || !isUuid(raw.deviceId)) return fresh();
  const accounts: Record<string, Account> = {};
  if (isObject(raw.accounts)) {
    for (const [id, a] of Object.entries(raw.accounts)) {
      if (!isUuid(id) || !isObject(a) || typeof a.token !== 'string' || a.token.length < 32) continue;
      const state: AccountState = a.state === 'invalid' || a.state === 'rejected' ? a.state : 'active';
      accounts[id] = {
        token: a.token,
        registered: a.registered === true,
        register: a.registered === true || !isObject(a.register) ? null : (a.register as unknown as RegisterPayload),
        state,
        leaving: a.leaving === true,
      };
    }
  }
  const outbox = Array.isArray(raw.outbox)
    ? (raw.outbox.filter(
        (x) => isObject(x) && typeof x.key === 'string' && typeof x.userId === 'string' && isObject(x.body) && typeof x.rev === 'number' && x.userId in accounts,
      ) as unknown as OutboxItem[])
    : [];
  const localDays: SyncData['localDays'] = {};
  if (isObject(raw.localDays)) {
    for (const [id, days] of Object.entries(raw.localDays)) {
      if (!(id in accounts) || !isObject(days)) continue;
      const clean: Record<string, number> = {};
      for (const [date, n] of Object.entries(days)) if (typeof n === 'number' && Number.isFinite(n) && n >= 0) clean[date] = Math.min(DAY_MAX, Math.floor(n));
      localDays[id] = clean;
    }
  }
  return { v: 1, deviceId: raw.deviceId, accounts, outbox, localDays };
}

let data: SyncData = sanitize(readJson<unknown>(KEY, null));
let queuedListener: ((urgent: boolean) => void) | null = null;

// ほかのタブが 書いたら 読みなおす（2つのタブで 開いたとき、古い中身で 上書きして 歩数を なくさないように）
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    if (e.newValue === null) {
      data = fresh();
      return;
    }
    try {
      data = sanitize(JSON.parse(e.newValue));
    } catch {
      // こわれた値は 使わない
    }
  });
}

function save(next: SyncData) {
  data = next;
  writeJson(KEY, data);
}

/** 送る変更が 積まれたときに 知らせてほしい 関数を 1つ 登録する（urgent：すぐ送る） */
export function onQueued(listener: ((urgent: boolean) => void) | null): void {
  queuedListener = listener;
}

function notify(urgent: boolean) {
  queuedListener?.(urgent);
}

export function getSyncData(): SyncData {
  return data;
}

export function getAccount(userId: string): Account | null {
  return data.accounts[userId] ?? null;
}

/** 追いかけている（送る）利用者か。サーバーに つながらない／拒まれた人は false */
function tracked(userId: string): Account | null {
  const a = data.accounts[userId];
  return a && a.state === 'active' ? a : null;
}

/**
 * 変えたことを ためておく利用者か（見せる相手・目標・プロフィール）。
 * 合言葉が 使えない間（invalid）に 変えたことも ためて、入りなおしたあとで 送る。ためないと、画面では「見せていない」のに
 * 管理者には 見えつづける（N-14）。項目ごとに 1件だけなので、入りなおさなくても ふえつづけない。
 * 登録を 拒まれた人・サーバーに つないだことの ない人の分は、送る先が ないので ためない
 */
function keepsChanges(userId: string): boolean {
  const a = data.accounts[userId];
  return a !== undefined && a.state !== 'rejected';
}

function queue(userId: string, body: ChangeBody, urgent = false) {
  save({ ...data, outbox: upsertItem(data.outbox, userId, body) });
  notify(urgent);
}

// ---------- store.ts から 呼ぶ ----------

/** 新しく登録した人を 追いかけはじめる（すぐ サーバーに 登録する） */
export function trackRegister(user: AppUser, at: Date = new Date()): void {
  if (user.sample || !isUuid(user.id) || data.accounts[user.id]) return;
  const account: Account = { token: newToken(), registered: false, register: toRegisterPayload(user), state: 'active', leaving: false };
  // つながらない設定のときに 登録して、あとから つないだ人は、それまでの 歩数も この端末の分として 送る（新しく登録した人は 空）
  const mine: Record<string, number> = {};
  let outbox = data.outbox;
  for (const [date, n] of Object.entries(user.days)) {
    if (!(n > 0)) continue;
    mine[date] = Math.min(DAY_MAX, Math.floor(n));
    outbox = upsertItem(outbox, user.id, { type: 'day', date, steps: mine[date], at: at.toISOString() });
  }
  save({ ...data, accounts: { ...data.accounts, [user.id]: account }, localDays: { ...data.localDays, [user.id]: mine }, outbox });
  notify(true);
}

/**
 * この端末で 歩いた分を 足す。その日の「この端末の合計」を 送る項目に する。
 * サーバーと つながっていない間（合言葉を 知らないと 言われた など）も 数えておき、つなぎなおしたときに 送る（adoptAccount）
 */
export function trackSteps(userId: string, date: string, steps: number, at: Date = new Date()): void {
  const account = data.accounts[userId];
  if (!account || !(steps > 0)) return;
  const mine = { ...(data.localDays[userId] ?? {}) };
  mine[date] = Math.min(DAY_MAX, (mine[date] ?? 0) + Math.floor(steps));
  const localDays = { ...data.localDays, [userId]: mine };
  if (account.state !== 'active') {
    save({ ...data, localDays });
    return;
  }
  const body: ChangeBody = { type: 'day', date, steps: mine[date], at: at.toISOString() };
  save({ ...data, localDays, outbox: upsertItem(data.outbox, userId, body) });
  notify(false);
}

/** サーバーに 記録を送っている利用者か（そうなら「最後に記録を受け取った日時」は サーバーが 受け取ったときに かえる） */
export function isTracked(userId: string): boolean {
  return tracked(userId) !== null;
}

export function trackGame(user: AppUser, at: Date = new Date()): void {
  if (!tracked(user.id)) return;
  queue(user.id, { type: 'game', game: toWireGame(user.game), at: at.toISOString() });
}

export function trackProfile(user: AppUser, at: Date = new Date()): void {
  if (!keepsChanges(user.id)) return;
  queue(user.id, { type: 'profile', profile: toWireProfilePatch(user), changedAt: at.toISOString() });
}

/** 目標歩数の変更（プロフィールとは 別の 1件。changedAt は 端末で 変えた日時） */
export function trackGoal(userId: string, dailyGoalSteps: number, changedAt: string): void {
  if (!keepsChanges(userId)) return;
  queue(userId, { type: 'goal', dailyGoalSteps, changedAt });
}

/**
 * まだ送っていない 目標の変更が あるか（あるあいだは サーバーの目標を 取りこまない）。
 * 前の版で 積んだ「目標入りの プロフィール」も 目標の変更として あつかう
 */
export function hasPendingGoal(userId: string): boolean {
  return data.outbox.some(
    (x) => x.userId === userId && (x.body.type === 'goal' || (x.body.type === 'profile' && 'dailyGoalSteps' in (x.body.profile as object))),
  );
}

export function trackShare(userId: string, target: ShareTarget, agreed: boolean, changedAt: string): void {
  if (!keepsChanges(userId)) return;
  queue(userId, { type: 'share', target, agreed, changedAt });
}

/** サーバーから 取りこんだ人を 追いかけはじめる（この端末での ログインのあと）。mine は サーバーに すでにある この端末の分 */
export function adoptAccount(userId: string, token: string, mine: Record<string, number>): void {
  if (!isUuid(userId)) return;
  const known = data.localDays[userId] ?? {};
  const merged: Record<string, number> = { ...known };
  for (const [date, n] of Object.entries(mine)) merged[date] = Math.max(merged[date] ?? 0, Math.min(DAY_MAX, n));
  // サーバーに まだ届いていない この端末の分（つながっていない間に 歩いた分など）は 送りなおす
  let outbox = data.outbox;
  const at = new Date().toISOString();
  for (const [date, n] of Object.entries(merged)) {
    if (n > (mine[date] ?? 0)) outbox = upsertItem(outbox, userId, { type: 'day', date, steps: n, at });
  }
  save({
    ...data,
    accounts: { ...data.accounts, [userId]: { token, registered: true, register: null, state: 'active', leaving: false } },
    localDays: { ...data.localDays, [userId]: merged },
    outbox,
  });
}

/**
 * 1人分の 追いかけを 消す（ログアウトのとき C-03）：合言葉・まだ送っていない変更・この端末で 歩いた分。
 * ほかの人の分と 端末の ID は そのまま残す（保存の形は かえない）
 */
export function removeAccount(userId: string): void {
  if (!(userId in data.accounts) && !(userId in data.localDays) && !data.outbox.some((x) => x.userId === userId)) return;
  const accounts = { ...data.accounts };
  delete accounts[userId];
  const localDays = { ...data.localDays };
  delete localDays[userId];
  save({ ...data, accounts, localDays, outbox: data.outbox.filter((x) => x.userId !== userId) });
}

/** この端末の 追いかけを すべて消す（resetAll のとき）。端末の ID も つくりなおす */
export function clearSyncData(): void {
  removeKey(KEY);
  data = fresh();
}

// ---------- sync.ts から 呼ぶ ----------

export function markRegistered(userId: string): void {
  const a = data.accounts[userId];
  if (!a) return;
  save({ ...data, accounts: { ...data.accounts, [userId]: { ...a, registered: true, register: null } } });
}

export function setAccountState(userId: string, state: AccountState): void {
  const a = data.accounts[userId];
  if (!a || a.state === state) return;
  save({ ...data, accounts: { ...data.accounts, [userId]: { ...a, state } } });
}

/** ログアウトした しるしを つける／入りなおしたので 外す */
export function setLeaving(userId: string, leaving: boolean): void {
  const a = data.accounts[userId];
  if (!a || a.leaving === leaving) return;
  save({ ...data, accounts: { ...data.accounts, [userId]: { ...a, leaving } } });
}

/** 送れた項目を 消す（送っている間に 値が かわった項目は 残る） */
export function ackSent(sent: OutboxItem[]): void {
  if (sent.length === 0) return;
  save({ ...data, outbox: ackItems(data.outbox, sent) });
}

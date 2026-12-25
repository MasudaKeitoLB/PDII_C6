// サーバーに まだ送っていない変更と、端末ごとの合言葉（トークン）を ブラウザに 持っておく（設計の3章）。
// 保存先は hoho.sync.v1。利用者の記録（hoho.v2）とは 別に持つので、こちらを消しても 記録は 残る。
//
// - 値の出し入れだけ。通信は sync.ts が する（ここは store.ts からも 呼ばれるので、sync.ts は 読みこまない）
// - 利用者ごとに 合言葉（token）を 1つ持つ。サーバーには そのハッシュだけが 残る
// - サンプルの利用者・ID が UUID でない古い利用者は 追いかけない（ブラウザの中だけで 動く）

import { now } from './dates.ts';
import { newToken, newUuid } from './ids.ts';
import { ackItems, isNewer, itemKey, upsertItem, type ChangeBody, type OutboxItem } from './outbox.ts';
import { isLater, toRegisterPayload, toWireGame, toWireProfilePatch, type RegisterPayload } from './syncMerge.ts';
import { tabState } from './tabState.ts';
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
  /** さいごに サーバーと 話した日時（サーバーの時計。くらべるときに くるわないよう、もらった 文字の まま） */
  serverAt?: string;
  /** サーバーが 受けとらなかった 変更が あった日時。サーバーの 記録に そろえたら null（M-05） */
  lastSyncWarning?: string | null;
  /** サーバーに ある お名前。合言葉が 使えない間に お名前を 変えても、前の お名前で 入りなおせるように 覚えておく */
  name?: string;
  /**
   * 同じ お名前・誕生日・文字で、先に 登録した 記録が サーバーに あるか（H-02）。まだ わからなければ 入っていない。
   * none：ない／ask：ある（つづきから はじめるかを 聞く）／join：入りなおした人（あれば 聞かずに まとめる）／apart：ちがう人だと 答えた
   */
  older?: 'none' | 'ask' | 'join' | 'apart';
}

export interface SyncData {
  v: 1;
  deviceId: string;
  accounts: Record<string, Account>;
  outbox: OutboxItem[];
  /**
   * 利用者ごと・日ごとの「この端末で 歩いた分」（サーバーには 端末ごとの 合計を送り、サーバーが 端末をまたいで 足す）。
   * 0 は、べつの日へ うつした しるし（moveDay）
   */
  localDays: Record<string, Record<string, number>>;
  /** 同じ人の べつの記録に まとめた 記録（H-02）：前の ID → いまの ID */
  joined: Record<string, string>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

const DAY_MAX = 100_000;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function fresh(): SyncData {
  return { v: 1, deviceId: newUuid(), accounts: {}, outbox: [], localDays: {}, joined: {} };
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
        ...(typeof a.serverAt === 'string' && { serverAt: a.serverAt }),
        ...(typeof a.lastSyncWarning === 'string' && { lastSyncWarning: a.lastSyncWarning }),
        ...(typeof a.name === 'string' && { name: a.name }),
        ...((a.older === 'none' || a.older === 'ask' || a.older === 'join' || a.older === 'apart') && { older: a.older }),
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
  const joined: SyncData['joined'] = {};
  if (isObject(raw.joined)) for (const [from, to] of Object.entries(raw.joined)) if (isUuid(from) && isUuid(to)) joined[from] = to;
  return { v: 1, deviceId: raw.deviceId, accounts, outbox, localDays, joined };
}

/** 保存してある 中身。2つのタブで 開いても、古い中身で 上書きして 歩数を なくさない（決まりは lib/tabState.ts） */
const store = tabState<SyncData>(KEY, sanitize);
let queuedListener: ((urgent: boolean) => void) | null = null;

/** 送る変更が 積まれたときに 知らせてほしい 関数を 1つ 登録する（urgent：すぐ送る） */
export function onQueued(listener: ((urgent: boolean) => void) | null): void {
  queuedListener = listener;
}

function notify(urgent: boolean) {
  queuedListener?.(urgent);
}

export function getSyncData(): SyncData {
  return store.get();
}

/** ほかのタブで 変わっていれば 読みなおす */
export function refreshSyncData(): SyncData {
  return store.refresh();
}

/** 画面に 知らせる（合言葉が 切れた など。L-05） */
export function subscribeSyncData(listener: () => void): () => void {
  return store.subscribe(listener);
}

function follow(joined: SyncData['joined'], userId: string): string {
  let id = userId;
  for (let i = 0; i < 20 && joined[id] !== undefined; i++) id = joined[id];
  return id;
}

/** べつの記録に まとめた人（H-02）なら、いまの 記録の ID。画面や ほかのタブが 前の ID を 持っていても 歩数を なくさない */
export function currentId(userId: string): string {
  return follow(getSyncData().joined, userId);
}

/** この端末の ID（サーバーは これごとに 歩数を 持つ）。タブごとに ちがう ものに ならないよう、使う前に 保存する */
export function getDeviceId(): string {
  return store.ensureSaved().deviceId;
}

export function getAccount(userId: string): Account | null {
  return getSyncData().accounts[userId] ?? null;
}

/** 追いかけている（送る）利用者か。サーバーに つながらない／拒まれた人は false */
function tracked(userId: string): Account | null {
  const a = getAccount(userId);
  return a && a.state === 'active' ? a : null;
}

/**
 * 台帳の 1日分を 送る形。べつの記録を まとめた人（H-02）の分は、まとめた 先に 登録する 前の 日でも、歩いた日の まま 受けとってもらう
 */
function dayOf(d: SyncData, userId: string, date: string, steps: number, at: string): ChangeBody {
  return { type: 'day', date, steps, at, ...(Object.values(d.joined).includes(userId) && { joined: true }) };
}

/** 1人分の 合言葉などを 変える（いない人・変わらない ときは そのまま） */
function updateAccount(userId: string, fn: (a: Account) => Account): void {
  store.update((d) => {
    const before = d.accounts[userId];
    const after = before && fn(before);
    return after === before ? d : { ...d, accounts: { ...d.accounts, [userId]: after } };
  });
}

/**
 * 変えたことを ためておく利用者か（見せる相手・目標・プロフィール）。
 * 合言葉が 使えない間（invalid）に 変えたことも ためて、入りなおしたあとで 送る。ためないと、画面では「見せていない」のに
 * 管理者には 見えつづける（N-14）。項目ごとに 1件だけなので、入りなおさなくても ふえつづけない。
 * 登録を 拒まれた人・サーバーに つないだことの ない人の分は、送る先が ないので ためない
 */
function keepsChanges(userId: string): boolean {
  const a = getAccount(userId);
  return a !== null && a.state !== 'rejected';
}

function queue(userId: string, change: ChangeBody) {
  // 端末の時計が おくれていても 負けないように、「変える前に サーバーと 話した日時」を つけて 送る（M-05）
  const after = getAccount(userId)?.serverAt;
  const body = 'changedAt' in change && after ? { ...change, after } : change;
  store.update((d, again) => {
    if (!d.accounts[userId]) return d;
    // もう一度 当てる ときは、ほかのタブが あとから 積んだ 変更を 古い値に もどさない
    const waiting = again ? d.outbox.find((x) => x.key === itemKey(userId, body)) : undefined;
    return waiting && isNewer(waiting.body, body) ? d : { ...d, outbox: upsertItem(d.outbox, userId, body) };
  });
  notify(false);
}

// ---------- store.ts から 呼ぶ ----------

/**
 * 新しく登録した人を 追いかけはじめる（すぐ サーバーに 登録する）。
 * 合言葉が 使えない人（invalid）は、サーバーに もう いないと わかったときだけ 呼ぶ：この端末の 記録で 登録しなおす
 */
export function trackRegister(user: AppUser, at: Date = now()): void {
  const known = (d: SyncData) => d.accounts[user.id] !== undefined && d.accounts[user.id].state !== 'invalid';
  if (user.sample || !isUuid(user.id) || known(getSyncData())) return;
  const account: Account = { token: newToken(), registered: false, register: toRegisterPayload(user), state: 'active', leaving: false };
  store.update((d) => {
    if (known(d)) return d;
    // つながらない設定のときに 登録して、あとから つないだ人は、それまでの 歩数も この端末の分として 送る（新しく登録した人は 空）
    const mine: Record<string, number> = {};
    let outbox = d.outbox;
    for (const [date, n] of Object.entries(d.localDays[user.id] ?? user.days)) {
      if (!(n > 0)) continue;
      mine[date] = Math.min(DAY_MAX, Math.floor(n));
      outbox = upsertItem(outbox, user.id, { type: 'day', date, steps: mine[date], at: at.toISOString() });
    }
    return { ...d, accounts: { ...d.accounts, [user.id]: account }, localDays: { ...d.localDays, [user.id]: mine }, outbox };
  });
  notify(true);
}

/**
 * この端末で 歩いた分を 足す。その日の「この端末の合計」を 送る項目に し、その 合計を 返す（追いかけていない人は null）。
 * サーバーと つながっていない間（合言葉を 知らないと 言われた など）も 数えておき、つなぎなおしたときに 送る（adoptAccount）
 */
export function trackSteps(walker: string, date: string, steps: number, at: Date = now()): number | null {
  if (!(steps > 0)) return null;
  const next = store.update((d) => {
    const userId = follow(d.joined, walker);
    const account = d.accounts[userId];
    if (!account) return d;
    const mine = { ...(d.localDays[userId] ?? {}) };
    mine[date] = Math.min(DAY_MAX, (mine[date] ?? 0) + Math.floor(steps));
    const localDays = { ...d.localDays, [userId]: mine };
    if (account.state !== 'active') return { ...d, localDays };
    return { ...d, localDays, outbox: upsertItem(d.outbox, userId, { type: 'day', date, steps: mine[date], at: at.toISOString() }) };
  });
  const userId = currentId(walker);
  if (tracked(userId)) notify(false);
  return next.accounts[userId] ? next.localDays[userId][date] : null;
}

/** サーバーに 記録を送っている利用者か（そうなら「最後に記録を受け取った日時」は サーバーが 受け取ったときに かえる） */
export function isTracked(userId: string): boolean {
  return tracked(userId) !== null;
}

export function trackGame(user: AppUser, at: Date = now()): void {
  if (!tracked(user.id)) return;
  queue(user.id, { type: 'game', game: toWireGame(user.game), at: at.toISOString() });
}

export function trackProfile(user: AppUser, at: Date = now()): void {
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
  return getSyncData().outbox.some(
    (x) => x.userId === userId && (x.body.type === 'goal' || (x.body.type === 'profile' && 'dailyGoalSteps' in (x.body.profile as object))),
  );
}

/** まだ送っていない プロフィール（名前・呼び名・身長・体重・文字の大きさ）の変更が あるか */
export function hasPendingProfile(userId: string): boolean {
  return getSyncData().outbox.some((x) => x.userId === userId && x.body.type === 'profile');
}

/** まだ送っていない 見せる／やめる の変更が あるか */
export function hasPendingShare(userId: string, target: ShareTarget): boolean {
  return getSyncData().outbox.some((x) => x.userId === userId && x.body.type === 'share' && x.body.target === target);
}

export function trackShare(userId: string, target: ShareTarget, agreed: boolean, changedAt: string): void {
  if (!keepsChanges(userId)) return;
  queue(userId, { type: 'share', target, agreed, changedAt });
}

/**
 * サーバーから 取りこんだ人を 追いかけはじめる（この端末での ログインのあと）。mine は サーバーに すでにある この端末の分。
 * more：取りこんだ 記録の いちばん 新しい日時（serverAt）と お名前（name）、この端末に 台帳が ない ときの 台帳（days）
 */
export function adoptAccount(
  userId: string,
  token: string,
  mine: Record<string, number>,
  more: { serverAt?: string; name?: string; days?: Record<string, number> } = {},
): void {
  if (!isUuid(userId)) return;
  const at = now().toISOString();
  const { serverAt, name, days } = more;
  const account: Account = { token, registered: true, register: null, state: 'active', leaving: false, ...(serverAt && { serverAt }), ...(name && { name }), older: 'none' };
  store.update((d) => {
    const merged: Record<string, number> = { ...(d.localDays[userId] ?? days) };
    for (const [date, n] of Object.entries(mine)) merged[date] = Math.max(merged[date] ?? 0, Math.min(DAY_MAX, n));
    // サーバーに まだ届いていない この端末の分（つながっていない間に 歩いた分など）は 送りなおす
    let outbox = d.outbox;
    for (const [date, n] of Object.entries(merged)) {
      if (n > (mine[date] ?? 0)) outbox = upsertItem(outbox, userId, dayOf(d, userId, date, n, at));
    }
    const { [userId]: _again, ...joined } = d.joined;
    return { ...d, accounts: { ...d.accounts, [userId]: account }, localDays: { ...d.localDays, [userId]: merged }, outbox, joined };
  });
}

/**
 * 同じ人の 2つの 記録を まとめる（H-02）：from で 歩いた分を to の 台帳へ うつす。1回の 書きこみで うつすので、
 * とちゅうで 止まっても 消えない・二重に ならない。from の ほうは、見せるのを やめてから 合言葉を 片づける（leaving）。
 * walked は、from に 台帳が ないとき（つながらない設定で 登録した人）の 歩数
 */
export function joinAccount(from: string, to: string, walked: Record<string, number>): void {
  const at = now().toISOString();
  store.update((d) => {
    if (from === to || !d.accounts[to] || d.joined[from] !== undefined) return d;
    const days = { ...(d.localDays[to] ?? {}) };
    let outbox = d.outbox.filter((x) => x.userId !== from);
    for (const [date, n] of Object.entries(d.localDays[from] ?? walked)) {
      if (!(n > 0)) continue;
      days[date] = Math.min(DAY_MAX, (days[date] ?? 0) + Math.floor(n));
      outbox = upsertItem(outbox, to, { type: 'day', date, steps: days[date], at, joined: true });
    }
    const { [from]: account, ...accounts } = d.accounts;
    const { [from]: _moved, ...localDays } = d.localDays;
    if (account?.state === 'active') {
      const hidden = { agreed: false, changedAt: at };
      const register = account.register && { ...account.register, shares: { facility: hidden, careManager: hidden } };
      accounts[from] = { ...account, register, leaving: true };
      for (const target of ['facility', 'careManager'] as const) {
        outbox = upsertItem(outbox, from, { type: 'share', target, ...hidden, ...(account.serverAt && { after: account.serverAt }) });
      }
    }
    return { ...d, accounts, outbox, localDays: { ...localDays, [to]: days }, joined: { ...d.joined, [from]: to } };
  });
  notify(true);
}

function setOlder(userId: string, next: (older: Account['older']) => Account['older']): void {
  updateAccount(userId, (a) => (next(a.older) === a.older ? a : { ...a, older: next(a.older) }));
}

/** 先に 登録した 記録が あるか（サーバーの 答え）。ちがう人だと 答えたあとは もう 聞かない */
export function noteOlder(userId: string, found: boolean): void {
  setOlder(userId, (older) => (older === 'apart' || (found && older === 'join') ? older : found ? 'ask' : 'none'));
}

/** 入りなおした人：先に 登録した 記録が あると わかったら、聞かずに まとめる */
export function joinWhenFound(userId: string): void {
  setOlder(userId, (older) => older ?? 'join');
}

/** 「ちがう人です」と 答えた */
export function keepApart(userId: string): void {
  setOlder(userId, () => 'apart');
}

/**
 * サーバーから 取りこんだ「この端末の分」（mine）と 台帳を くらべ、サーバーに 足りない日を 送りなおす。
 * 送った しるしが 残っていて 届いていなかった分も、ここで そろう。
 * canSend：since より 前の日（サーバーが 返さないので くらべられない）や、受けとってもらえない日は false
 */
export function reconcileDays(userId: string, token: string, mine: Record<string, number>, canSend: (date: string) => boolean): void {
  const at = now().toISOString();
  let missing = false;
  store.update((d) => {
    if (d.accounts[userId]?.token !== token) return d;
    const days = { ...(d.localDays[userId] ?? {}) };
    let outbox = d.outbox;
    let changed = false;
    for (const [date, n] of Object.entries(mine)) {
      if (n <= (days[date] ?? 0)) continue;
      days[date] = Math.min(DAY_MAX, n);
      changed = true;
    }
    for (const [date, n] of Object.entries(days)) {
      if (n <= (mine[date] ?? 0) || !canSend(date) || outbox.some((x) => x.key === `day:${userId}:${date}`)) continue;
      outbox = upsertItem(outbox, userId, dayOf(d, userId, date, n, at));
      missing = true;
    }
    return changed || outbox !== d.outbox ? { ...d, localDays: { ...d.localDays, [userId]: days }, outbox } : d;
  });
  if (missing) notify(false);
}

/**
 * サーバーが 日付を 受けとらなかった 歩数を、正しい日へ うつす（時計が 大きく ずれた 端末で 歩いた分。M-05）。
 * 台帳の もとの日は、表示と 冒険も うつす しるしに 0 で 残す（store.ts の followOwnDays）
 */
export function moveDay(userId: string, from: string, to: string): void {
  const at = now().toISOString();
  store.update((d) => {
    const days = d.localDays[userId];
    if (from === to || !days?.[from]) return d;
    const steps = Math.min(DAY_MAX, (days[to] ?? 0) + days[from]);
    const outbox = d.outbox.filter((x) => x.key !== `day:${userId}:${from}`);
    return {
      ...d,
      localDays: { ...d.localDays, [userId]: { ...days, [from]: 0, [to]: steps } },
      outbox: upsertItem(outbox, userId, { type: 'day', date: to, steps, at }),
    };
  });
}

/**
 * 1人分の 追いかけを 消す（ログアウトのとき C-03）：合言葉・まだ送っていない変更・この端末で 歩いた分。
 * ほかの人の分と 端末の ID は そのまま残す（保存の形は かえない）
 */
export function removeAccount(userId: string): void {
  store.update((d) => {
    if (!(userId in d.accounts) && !(userId in d.localDays) && !d.outbox.some((x) => x.userId === userId)) return d;
    const { [userId]: _account, ...accounts } = d.accounts;
    const { [userId]: _days, ...localDays } = d.localDays;
    // まとめた しるしは、まとめた 先が いなくなるまで のこす（ほかのタブが 前の ID で 呼んでも いまの 記録に 入るように）
    const joined = Object.fromEntries(Object.entries(d.joined).filter(([, to]) => to !== userId));
    return { ...d, accounts, localDays, outbox: d.outbox.filter((x) => x.userId !== userId), joined };
  });
}

/** この端末の 追いかけを すべて消す（resetAll のとき）。端末の ID も つくりなおす */
export function clearSyncData(): void {
  const empty = fresh();
  store.update(() => empty);
}

// ---------- sync.ts から 呼ぶ ----------

export function markRegistered(userId: string): void {
  updateAccount(userId, (a) => (a.registered ? a : { ...a, registered: true, register: null, ...(a.register && { name: a.register.profile.name }) }));
}

/** サーバーに ある お名前を 覚える */
export function noteServerName(userId: string, name: string): void {
  updateAccount(userId, (a) => (a.name === name ? a : { ...a, name }));
}

/** token：返事を もらった ときの 合言葉。待っている間に 入りなおして かわっていたら、新しい ほうには さわらない */
export function setAccountState(userId: string, state: AccountState, token?: string): void {
  updateAccount(userId, (a) => (a.state === state || (token !== undefined && a.token !== token) ? a : { ...a, state }));
}

/** サーバーと 話した日時を 覚える（つぎに 変えたことを 送るときに つける） */
export function noteServerTime(userId: string, at: string): void {
  updateAccount(userId, (a) => (isLater(at, a.serverAt) ? { ...a, serverAt: at } : a));
}

/** サーバーが 受けとらなかった 変更が ある：サーバーの 記録に そろえるまで 覚えておく（M-05） */
export function recordSyncSkipped(userId: string, count: number): void {
  if (!(count > 0)) return;
  const at = now().toISOString();
  updateAccount(userId, (a) => (a.lastSyncWarning ? a : { ...a, lastSyncWarning: at }));
}

/** サーバーの 記録に そろえた */
export function clearSyncWarning(userId: string): void {
  updateAccount(userId, (a) => (a.lastSyncWarning ? { ...a, lastSyncWarning: null } : a));
}

/** ログアウトした しるしを つける／入りなおしたので 外す */
export function setLeaving(userId: string, leaving: boolean): void {
  updateAccount(userId, (a) => (a.leaving === leaving ? a : { ...a, leaving }));
}

/** 送れた項目を 消す（送っている間に 値が かわった項目は 残る） */
export function ackSent(sent: OutboxItem[]): void {
  store.update((d) => {
    const outbox = ackItems(d.outbox, sent);
    return outbox.length === d.outbox.length ? d : { ...d, outbox };
  });
}

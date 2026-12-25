// おだい・広告・特典の データの 出し入れ（S-10・S-11・S-14）。
// サーバーに つながる 設定では RPC、つながらない 設定（デモ・動作テスト）と サンプルの人は 端末の中の 見本。どちらも 同じ 関数で 使う。
// 見本の ほうも サーバーの 関数（20261226110000_hoho_content.sql）と 同じ 決まり・同じ 返事に する。

import { useEffect, useSyncExternalStore } from 'react';
import { callAdminRpc } from './adminServer.ts';
import {
  checkContent,
  forUsers,
  inPeriod,
  parseAdminContent,
  parseLive,
  parseRedemption,
  parseRedemptions,
  type AdminContent,
  type ContentBody,
  type ContentKind,
  type CouponBody,
  type LiveContent,
  type LiveCoupon,
  type Redemption,
} from './content.ts';
import { dayKey, now } from './dates.ts';
import { playOf, pointBalance } from './play.ts';
import { callRpc } from './server.ts';
import { serverConfig } from './serverConfig.ts';
import { readJson, removeKey, writeJson } from './storage.ts';
import { findUser, getStore, onReset, subscribe as subscribeStore, updatePlay } from './store.ts';
import { flush } from './sync.ts';
import { getAccount } from './syncQueue.ts';
import type { AdminAccount, AppUser } from './types.ts';

/** 端末の中の 見本（デモ用の「サーバー」） */
const DEMO_KEY = 'hoho.content.demo.v1';
/** サーバーから 前に もらった 一覧。電波の 弱い お店でも 交換ずみの 特典を 見せられるように 残す */
const CACHE_KEY = 'hoho.content.cache.v1';
/** 開いた 画面で 取りなおす 間隔 */
const REFRESH_MS = 5 * 60_000;

// ---------- 見本の データ ----------

interface DemoData {
  items: AdminContent[];
  /** 利用者の id → 交換した 特典 */
  redemptions: Record<string, Redemption[]>;
}

/** 見本の id は 決めておく（動作テストと、ポイントの 記録の id が かわらないように） */
const demoId = (n: number) => `00000000-0000-4000-b000-${String(n).padStart(12, '0')}`;

function sampleItems(): AdminContent[] {
  const at = now().toISOString();
  const day = (offset: number) => dayKey(new Date(now().getFullYear(), now().getMonth(), now().getDate() + offset));
  const open = { startsOn: null, endsOn: null, sample: true };
  const make = (n: number, kind: ContentKind, draft: ContentBody, published = true, redeemed = 0): AdminContent => ({
    id: demoId(n),
    kind,
    draft,
    rev: 1,
    live: published ? draft : null,
    liveRev: published ? 1 : null,
    stoppedAt: null,
    updatedAt: at,
    redeemed,
    used: 0,
  });
  return [
    make(1, 'ad', { ...open, title: '玄関に 季節の 花を', text: '1本から お包みします。\n散歩の 帰りに お立ちよりください。', shop: '見本の 花屋', mark: 'flower', url: 'https://example.com/hana' }),
    make(2, 'coupon', { ...open, title: 'あたたかい お茶 1ぱい', text: '窓ぎわの 席で、ひと休み できます。', shop: '見本の 喫茶店', mark: 'tea', how: 'お会計の 前に、この画面を お店の人に 見せてください', cost: 100, stock: null }),
    make(3, 'coupon', { ...open, title: '季節の 花 1本', text: '色は お店で えらべます。', shop: '見本の 花屋', mark: 'flower', how: 'お店の人に この画面を 見せてください', cost: 300, stock: 20 }, true, 6),
    make(4, 'coupon', { ...open, title: 'やきたて パン 1こ', text: 'その日の やきたてを 1こ おわたしします。', shop: '見本の パン屋', mark: 'food', how: 'お会計の 前に、この画面を お店の人に 見せてください', cost: 200, stock: 10 }, true, 10),
    make(5, 'coupon', { ...open, title: 'おひるの 定食', text: '日がわりの 定食を 1食。', shop: '見本の 食堂', mark: 'food', how: '注文の ときに この画面を 見せてください', cost: 3000, stock: null }),
    make(6, 'quest', { title: '川ぞいの 道', text: 'いつもと ちがう 道を、のんびり どうぞ。', startsOn: day(0), endsOn: day(13), sample: true, goal: 'days', count: 5, points: 30, item: null }, false),
  ];
}

let demo: DemoData | null = null;
function getDemo(): DemoData {
  if (demo) return demo;
  const saved = readJson<unknown>(DEMO_KEY, null) as { items?: unknown; redemptions?: unknown } | null;
  if (saved && Array.isArray(saved.items) && typeof saved.redemptions === 'object' && saved.redemptions !== null) {
    demo = {
      items: saved.items.map(parseAdminContent).filter((i): i is AdminContent => i !== null),
      redemptions: Object.fromEntries(Object.entries(saved.redemptions).map(([id, list]) => [id, parseRedemptions(list)])),
    };
  } else {
    demo = { items: sampleItems(), redemptions: {} };
  }
  return demo;
}
function saveDemo(next: DemoData): void {
  demo = next;
  writeJson(DEMO_KEY, next);
  changed();
}

// ---------- 利用者の 画面 ----------

export interface UserContents {
  /** loading：はじめて 読んでいる／ready：いまの 一覧／offline：つながらない（前に もらった 一覧が あれば 出す） */
  state: 'loading' | 'ready' | 'offline';
  contents: LiveContent[];
  mine: Redemption[];
}

const listeners = new Set<() => void>();
const EMPTY: UserContents = { state: 'loading', contents: [], mine: [] };
const remote = new Map<string, UserContents & { at: number }>();
/** 見本の 一覧は 計算で 出すので、同じ あいだは 同じ ものを 返す（useSyncExternalStore の 決まり） */
const demoViews = new Map<string, { day: string; view: UserContents }>();

function changed(): void {
  demoViews.clear();
  listeners.forEach((l) => l());
}
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** サーバーに つながる人の 合言葉。null なら 端末の中の 見本を 使う（サンプルの人・つながらない 設定） */
function tokenOf(userId: string): string | null {
  return serverConfig.status === 'on' ? (getAccount(userId)?.token ?? null) : null;
}
const isRemote = (userId: string): boolean => serverConfig.status === 'on' && findUser(userId)?.sample !== true;

const withoutStock = (body: ContentBody): ContentBody => ('stock' in body ? { ...body, stock: null } : body);

function demoView(userId: string): UserContents {
  const today = dayKey(now());
  const known = demoViews.get(userId);
  if (known?.day === today) return known.view;
  const { items, redemptions } = getDemo();
  const contents = items
    .filter((i) => i.live !== null && i.stoppedAt === null && forUsers(i.kind, i.live, today))
    .map((i) => {
      const stock = i.live && 'stock' in i.live ? i.live.stock : null;
      return { id: i.id, kind: i.kind, body: withoutStock(i.live!), limited: stock !== null, soldOut: stock !== null && i.redeemed >= stock } as LiveContent;
    });
  const view: UserContents = { state: 'ready', contents, mine: redemptions[userId] ?? [] };
  demoViews.set(userId, { day: today, view });
  return view;
}

type Cache = Record<string, { contents: unknown; mine: unknown }>;
const readCache = (): Cache => {
  const raw = readJson<unknown>(CACHE_KEY, {});
  return typeof raw === 'object' && raw !== null ? (raw as Cache) : {};
};

export function getUserContents(userId: string): UserContents {
  return isRemote(userId) ? (remote.get(userId) ?? EMPTY) : demoView(userId);
}

function setRemote(userId: string, next: UserContents, at: number): void {
  remote.set(userId, { ...next, at });
  changed();
}

const loading = new Map<string, Promise<void>>();

/** いまの 一覧を 取りに行く。同時に 何度 呼んでも 1回だけ。force で なければ 5分は 取りなおさない */
export function loadUserContents(userId: string, force = false): Promise<void> {
  if (!isRemote(userId)) return Promise.resolve();
  const known = remote.get(userId);
  if (!force && known?.state === 'ready' && Date.now() - known.at < REFRESH_MS) return Promise.resolve();
  const running = loading.get(userId);
  if (running) return running;
  const job = (async () => {
    const token = tokenOf(userId);
    const res = token ? await callRpc<Record<string, unknown> | null>('hoho_content_live', { p_token: token }) : null;
    // 待っている間に ログアウトして 消えた人の 分は 残さない
    if (!findUser(userId)) return;
    if (res?.ok && res.data?.status === 'ok') {
      const view: UserContents = { state: 'ready', contents: parseLive(res.data.contents), mine: parseRedemptions(res.data.mine) };
      setRemote(userId, view, Date.now());
      writeJson(CACHE_KEY, { ...readCache(), [userId]: { contents: view.contents, mine: view.mine } });
      for (const r of view.mine) notePoints(userId, r);
      return;
    }
    const before = remote.get(userId) ?? EMPTY;
    const saved = readCache()[userId];
    const today = dayKey(now());
    setRemote(
      userId,
      before.state === 'loading' && saved
        ? { state: 'offline', contents: parseLive(saved.contents).filter((c) => forUsers(c.kind, c.body, today)), mine: parseRedemptions(saved.mine) }
        : { ...before, state: 'offline' },
      0,
    );
  })().finally(() => loading.delete(userId));
  loading.set(userId, job);
  return job;
}

/** いま 出ている おだい・広告・特典と、自分が 交換した 特典 */
export function useUserContents(userId: string): UserContents {
  useEffect(() => {
    void loadUserContents(userId);
  }, [userId]);
  return useSyncExternalStore(subscribe, () => getUserContents(userId));
}

// ---------- 特典の 交換 ----------

const pointsId = (couponId: string) => `coupon:${couponId}`;

/** 使った ポイントを 遊びの記録に 残す。id と 日時は サーバーの 交換と 同じなので、どの端末で 何度 しても 1回分 */
function notePoints(userId: string, r: Redemption): void {
  const user = findUser(userId);
  if (!user || playOf(user).points.some((p) => p.id === pointsId(r.id))) return;
  updatePlay(userId, (play) => ({ ...play, points: [...play.points, { id: pointsId(r.id), at: r.redeemedAt, kind: 'coupon', points: -r.cost, ref: r.id }] }));
}

/**
 * 特典に 使える ポイント。サーバーが 確かめられるのは「歩いて 敵を たおして ためた 分」だけなので、
 * おだいなどで もらった 分は ここに 入れない（SQL の hoho.coupon_points と 同じ 決まり）
 */
export function couponPoints(user: AppUser): number {
  const spent = playOf(user).points.reduce((sum, p) => (p.kind === 'coupon' ? sum + p.points : sum), 0);
  return Math.min(pointBalance(user), Math.max(0, user.game.points + spent));
}

export type RedeemStatus = 'ok' | 'short' | 'sold_out' | 'gone' | 'changed' | 'offline';
const REDEEM_STATUSES: readonly string[] = ['short', 'sold_out', 'gone', 'changed'];

/** 特典と 交換する。同じ 特典は 1人 1回（もう一度 呼んでも 二重に ならない） */
export async function redeemCoupon(userId: string, coupon: LiveCoupon): Promise<{ status: RedeemStatus; redemption?: Redemption }> {
  const user = findUser(userId);
  if (!user) return { status: 'gone' };
  const known = getUserContents(userId).mine.find((r) => r.id === coupon.id);
  if (known) return { status: 'ok', redemption: known };
  if (couponPoints(user) < coupon.body.cost) return { status: 'short' };

  if (!isRemote(userId)) return redeemDemo(userId, coupon);
  const token = tokenOf(userId);
  if (!token) return { status: 'offline' };
  // 歩いた分の ポイントを 先に 送る（サーバーが まだ 知らないと「足りない」に なるため）
  await flush();
  const res = await callRpc<Record<string, unknown> | null>('hoho_coupon_redeem', { p_token: token, p_coupon: coupon.id, p_cost: coupon.body.cost });
  if (!res.ok) return { status: 'offline' };
  const redemption = res.data?.status === 'ok' ? parseRedemption(res.data.redemption) : null;
  if (redemption) {
    notePoints(userId, redemption);
    replaceMine(userId, redemption);
    return { status: 'ok', redemption };
  }
  const status = res.data?.status;
  if (typeof status !== 'string' || !REDEEM_STATUSES.includes(status)) return { status: 'offline' };
  // おわった・かわった ときは 一覧を 新しく する
  if (status !== 'short') await loadUserContents(userId, true);
  return { status: status as RedeemStatus };
}

function replaceMine(userId: string, r: Redemption): void {
  const view = remote.get(userId) ?? { ...EMPTY, at: 0 };
  const mine = [r, ...view.mine.filter((m) => m.id !== r.id)].sort((a, b) => (a.redeemedAt < b.redeemedAt ? 1 : -1));
  const next: UserContents = { state: view.state, contents: view.contents, mine };
  setRemote(userId, next, view.at);
  writeJson(CACHE_KEY, { ...readCache(), [userId]: { contents: next.contents, mine } });
}

function redeemDemo(userId: string, coupon: LiveCoupon): { status: RedeemStatus; redemption?: Redemption } {
  const data = getDemo();
  const item = data.items.find((i) => i.id === coupon.id && i.kind === 'coupon');
  if (!item?.live || item.stoppedAt !== null || !inPeriod(item.live, dayKey(now()))) return { status: 'gone' };
  const body = item.live as CouponBody;
  if (body.cost !== coupon.body.cost) return { status: 'changed' };
  if (body.stock !== null && item.redeemed >= body.stock) return { status: 'sold_out' };
  const redemption: Redemption = {
    id: item.id,
    code: String(Math.floor(Math.random() * 10_000)).padStart(4, '0'),
    cost: body.cost,
    body: { ...body, stock: null },
    redeemedAt: now().toISOString(),
    usedAt: null,
  };
  saveDemo({
    items: data.items.map((i) => (i.id === item.id ? { ...i, redeemed: i.redeemed + 1 } : i)),
    redemptions: { ...data.redemptions, [userId]: [redemption, ...(data.redemptions[userId] ?? [])] },
  });
  notePoints(userId, redemption);
  return { status: 'ok', redemption };
}

export type UseStatus = 'ok' | 'used' | 'expired' | 'gone' | 'offline';

/** お店で 使った。2回目からは はじめに 使った 日時が 返る */
export async function markCouponUsed(userId: string, couponId: string): Promise<{ status: UseStatus; redemption?: Redemption }> {
  if (!isRemote(userId)) {
    const data = getDemo();
    const mine = data.redemptions[userId] ?? [];
    const r = mine.find((m) => m.id === couponId);
    if (!r) return { status: 'gone' };
    if (r.usedAt) return { status: 'used', redemption: r };
    if (r.body.endsOn !== null && r.body.endsOn < dayKey(now())) return { status: 'expired' };
    const used = { ...r, usedAt: now().toISOString() };
    saveDemo({
      items: data.items.map((i) => (i.id === couponId ? { ...i, used: i.used + 1 } : i)),
      redemptions: { ...data.redemptions, [userId]: mine.map((m) => (m.id === couponId ? used : m)) },
    });
    return { status: 'ok', redemption: used };
  }
  const token = tokenOf(userId);
  const res = token ? await callRpc<Record<string, unknown> | null>('hoho_coupon_use', { p_token: token, p_coupon: couponId }) : null;
  if (!res?.ok) return { status: 'offline' };
  const status = res.data?.status;
  const redemption = parseRedemption(res.data?.redemption);
  if ((status === 'ok' || status === 'used') && redemption) {
    replaceMine(userId, redemption);
    return { status, redemption };
  }
  return { status: status === 'expired' || status === 'gone' ? status : 'offline' };
}

// ---------- 運営者の 画面 ----------

export type AdminContentStatus = 'ok' | 'invalid' | 'changed' | 'over' | 'too_many' | 'forbidden' | 'invalid_token' | 'offline';
export interface AdminContentReply {
  status: AdminContentStatus;
  item?: AdminContent;
}
const ADMIN_STATUSES: readonly string[] = ['invalid', 'changed', 'over', 'too_many', 'forbidden', 'invalid_token'];
const failure = (status: string): AdminContentStatus => (ADMIN_STATUSES.includes(status) ? (status as AdminContentStatus) : 'offline');

export async function fetchContents(account: AdminAccount): Promise<{ status: AdminContentStatus; items: AdminContent[] }> {
  if (serverConfig.status !== 'on') {
    if (account.role !== 'operator') return { status: 'forbidden', items: [] };
    return { status: 'ok', items: [...getDemo().items].sort((a, b) => (a.updatedAt === b.updatedAt ? (a.id < b.id ? -1 : 1) : a.updatedAt < b.updatedAt ? 1 : -1)) };
  }
  const reply = await callAdminRpc('hoho_content_admin_list', {});
  if (reply.status !== 'ok' || !Array.isArray(reply.items)) return { status: failure(reply.status), items: [] };
  return { status: 'ok', items: reply.items.map(parseAdminContent).filter((i): i is AdminContent => i !== null) };
}

function changeDemo(account: AdminAccount, id: string, fn: (item: AdminContent) => AdminContent | AdminContentStatus): AdminContentReply {
  if (account.role !== 'operator') return { status: 'forbidden' };
  const data = getDemo();
  const item = data.items.find((i) => i.id === id);
  if (!item) return { status: 'changed' };
  const next = fn(item);
  if (typeof next === 'string') return { status: next };
  saveDemo({ ...data, items: data.items.map((i) => (i.id === id ? next : i)) });
  return { status: 'ok', item: next };
}

async function changeOnServer(name: string, args: Record<string, unknown>): Promise<AdminContentReply> {
  const reply = await callAdminRpc(name, args);
  if (reply.status !== 'ok') return { status: failure(reply.status) };
  const item = parseAdminContent(reply.item);
  return item ? { status: 'ok', item } : { status: 'offline' };
}

/** 下書きに 残す。rev は 開いたときの 番号（はじめて なら 0）。利用者に 出ている 中身は かわらない */
export async function saveContent(account: AdminAccount, id: string, kind: ContentKind, body: ContentBody, rev: number): Promise<AdminContentReply> {
  const checked = checkContent(kind, body);
  if (!checked.ok) return { status: 'invalid' };
  if (serverConfig.status === 'on') return changeOnServer('hoho_content_admin_save', { p_id: id, p_kind: kind, p_body: checked.body, p_rev: rev });
  const updatedAt = now().toISOString();
  if (rev === 0) {
    if (account.role !== 'operator') return { status: 'forbidden' };
    const data = getDemo();
    if (data.items.some((i) => i.id === id)) return { status: 'changed' };
    const item: AdminContent = { id, kind, draft: checked.body, rev: 1, live: null, liveRev: null, stoppedAt: null, updatedAt, redeemed: 0, used: 0 };
    saveDemo({ ...data, items: [item, ...data.items] });
    return { status: 'ok', item };
  }
  return changeDemo(account, id, (i) => (i.rev === rev && i.kind === kind ? { ...i, draft: checked.body, rev: rev + 1, updatedAt } : 'changed'));
}

/** 公開する。rev は 確かめた 下書きの 番号（確かめた あとに かわっていたら 公開しない） */
export async function publishContent(account: AdminAccount, id: string, rev: number): Promise<AdminContentReply> {
  if (serverConfig.status === 'on') return changeOnServer('hoho_content_admin_publish', { p_id: id, p_rev: rev });
  return changeDemo(account, id, (i) => {
    if (i.rev !== rev) return 'changed';
    if (i.draft.endsOn !== null && i.draft.endsOn < dayKey(now())) return 'over';
    const live = 'stock' in i.draft && i.draft.stock !== null ? { ...i.draft, stock: Math.max(i.draft.stock, i.redeemed) } : i.draft;
    return { ...i, live, liveRev: rev, stoppedAt: null };
  });
}

/** 止める。利用者の 画面から すぐに 消える（交換ずみの 特典は そのまま 使える） */
export async function stopContent(account: AdminAccount, id: string): Promise<AdminContentReply> {
  if (serverConfig.status === 'on') return changeOnServer('hoho_content_admin_stop', { p_id: id });
  return changeDemo(account, id, (i) => (i.live === null ? 'changed' : { ...i, stoppedAt: i.stoppedAt ?? now().toISOString() }));
}

// ---------- かたづけ ----------

onReset(() => {
  removeKey(DEMO_KEY);
  removeKey(CACHE_KEY);
  demo = null;
  remote.clear();
  changed();
});

// ログアウトして この端末から 消えた人の 分は 残さない
subscribeStore(() => {
  const left = new Set(getStore().users.map((u) => u.id));
  for (const id of remote.keys()) if (!left.has(id)) remote.delete(id);
  const cache = readCache();
  const kept = Object.entries(cache).filter(([id]) => left.has(id));
  if (kept.length < Object.keys(cache).length) writeJson(CACHE_KEY, Object.fromEntries(kept));
});

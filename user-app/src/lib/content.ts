// 運営者が 登録する おだい・広告・特典（S-02・S-10・S-11・S-14）の 形と 決まり。
// サーバーの hoho.clean_content（supabase/migrations/20261226110000_hoho_content.sql）と 同じ 決まり。
// 片方を 変えたら もう片方も 変える（supabase/tests/content.test.mjs が 同じ 入力で くらべる）。
// このファイルは React・保存・通信を 知らない（node --test で そのまま 読む）。

import { itemDef } from '../data/items.ts';
import { CLAIM_DAYS, shiftDay } from './quests.ts';
import { fnv1a } from './random.ts';

export type ContentKind = 'ad' | 'coupon' | 'quest';
export const KIND_LABEL: Record<ContentKind, string> = { ad: '広告', coupon: '特典', quest: 'おだい' };

/** お店の 絵。写真や 外の 絵は 使わない（読みこみで 追いかけられない・くずれない ように） */
export type ShopMark = 'shop' | 'tea' | 'flower' | 'food' | 'book';
export const SHOP_MARKS: { id: ShopMark; label: string }[] = [
  { id: 'shop', label: 'お店' },
  { id: 'tea', label: 'お茶' },
  { id: 'flower', label: '花' },
  { id: 'food', label: '食べもの' },
  { id: 'book', label: '本' },
];

interface Common {
  title: string;
  text: string;
  /** 出す 期間（YYYY-MM-DD。どちらの日も ふくむ）。null は 決めない */
  startsOn: string | null;
  endsOn: string | null;
  /** 本物の お店・催しでは ない「見本」 */
  sample: boolean;
}
export interface AdBody extends Common {
  shop: string;
  mark: ShopMark;
  /** お店の ページ（https だけ）。無ければ null */
  url: string | null;
}
export interface CouponBody extends Common {
  shop: string;
  mark: ShopMark;
  /** お店での 使い方 */
  how: string;
  /** 交換に いる ポイント */
  cost: number;
  /** 数の 限り。null は 限りなし */
  stock: number | null;
}
export interface QuestBody extends Common {
  goal: 'steps' | 'days';
  count: number;
  points: number;
  /** ごほうびの もの（data/items.ts の id）。無ければ null */
  item: string | null;
}
export interface BodyOf {
  ad: AdBody;
  coupon: CouponBody;
  quest: QuestBody;
}
export type ContentBody = BodyOf[ContentKind];

/** 入力の 上限（案）。SQL の hoho.clean_content と 同じ */
export const CONTENT_LIMITS = {
  title: 30,
  text: 120,
  shop: 20,
  how: 60,
  url: 300,
  cost: 100_000,
  stock: 100_000,
  steps: { min: 100, max: 1_000_000 },
  days: 366,
  points: 300,
} as const;

// ---------- 確かめる ----------

const HIDDEN = /[\u0001-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/;

/** 前後の 空きを 取り、長さと 使えない 文字を 確かめる。だめなら null */
export function cleanText(value: unknown, min: number, max: number, lines = false): string | null {
  if (value !== null && value !== undefined && typeof value !== 'string') return null;
  const text = (value ?? '').replace(/^[ \n\t　]+|[ \n\t　]+$/g, '');
  const length = [...text].length;
  if (length < min || length > max || HIDDEN.test(text) || (!lines && text.includes('\n'))) return null;
  return text;
}

/** 本当に ある 日（YYYY-MM-DD）か */
export function isDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value && value >= '2026-01-01' && value <= '2099-12-31';
}

const URL_SHAPE = /^https:\/\/([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9](:[0-9]{1,5})?([/?#][A-Za-z0-9._~:/?#@!$&'()*+,;=%-]*)?$/;

/** 外への リンクに 使ってよい アドレスだけを 返す（https だけ。javascript: などは null） */
export function safeUrl(value: unknown): string | null {
  const text = cleanText(value, 1, CONTENT_LIMITS.url);
  if (text === null || !URL_SHAPE.test(text)) return null;
  try {
    const url = new URL(text);
    return url.protocol === 'https:' && url.username === '' && url.password === '' ? text : null;
  } catch {
    return null;
  }
}
/** リンクの 行き先（お店の 名前だけで だまされないように、画面に 出す） */
export const hostOf = (url: string): string => new URL(url).host;

const isCount = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const spanDays = (from: string, to: string): number => (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;

export type FieldErrors = Record<string, string>;
export type Checked<K extends ContentKind> = { ok: true; body: BodyOf[K] } | { ok: false; errors: FieldErrors };

/** 中身を 確かめて、決まった 項目だけに そろえる。だめなら どの 項目が どう だめかを 返す */
export function checkContent<K extends ContentKind>(kind: K, raw: unknown): Checked<K> {
  const p = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const errors: FieldErrors = {};
  const text = (key: string, min: number, max: number, lines = false): string => {
    const v = cleanText(p[key], min, max, lines);
    if (v === null) {
      const typed = typeof p[key] === 'string' ? cleanText(p[key], 0, 100_000, true) : '';
      if (typed === '' && min > 0) errors[key] = '入れてください';
      else if (typed !== null && [...typed].length > max) errors[key] = `${max}文字までに してください`;
      else errors[key] = '使えない 文字が 入っています';
    }
    return v ?? '';
  };
  const count = (key: string, min: number, max: number): number => {
    const v = p[key];
    if (isCount(v, min, max)) return v;
    errors[key] = `${min.toLocaleString('ja-JP')}から ${max.toLocaleString('ja-JP')}までの 数を 入れてください`;
    return min;
  };
  const day = (key: string): string | null => {
    const v = p[key] ?? null;
    if (v === null || isDay(v)) return v;
    errors[key] = '日付を たしかめてください';
    return null;
  };

  const common: Common = { title: text('title', 1, CONTENT_LIMITS.title), text: text('text', 1, CONTENT_LIMITS.text, true), startsOn: day('startsOn'), endsOn: day('endsOn'), sample: p.sample === true };
  if (typeof p.sample !== 'boolean') errors.sample = '見本か どうかを えらんでください';
  if (common.startsOn && common.endsOn && common.startsOn > common.endsOn) errors.endsOn = 'はじまりより 後の 日に してください';

  const shopPart = () => {
    const mark = SHOP_MARKS.find((m) => m.id === p.mark)?.id;
    if (!mark) errors.mark = '絵を えらんでください';
    return { shop: text('shop', 1, CONTENT_LIMITS.shop), mark: mark ?? ('shop' as const) };
  };

  let body: ContentBody;
  if (kind === 'ad') {
    const typed = p.url === null || p.url === undefined ? '' : p.url;
    const url = typed === '' ? null : safeUrl(typed);
    if (typed !== '' && url === null) errors.url = 'https:// から はじまる アドレスを 入れてください';
    body = { ...common, ...shopPart(), url };
  } else if (kind === 'coupon') {
    const stock = p.stock === null || p.stock === undefined ? null : count('stock', 1, CONTENT_LIMITS.stock);
    body = { ...common, ...shopPart(), how: text('how', 0, CONTENT_LIMITS.how, true), cost: count('cost', 1, CONTENT_LIMITS.cost), stock };
  } else {
    if (common.startsOn === null) errors.startsOn ??= 'はじまりの 日を 入れてください';
    if (common.endsOn === null) errors.endsOn ??= 'おわりの 日を 入れてください';
    const goal = p.goal === 'days' ? 'days' : 'steps';
    if (p.goal !== 'days' && p.goal !== 'steps') errors.goal = '目標を えらんでください';
    // 期間より 長い 日数は 達成できない
    const longest = common.startsOn && common.endsOn ? Math.max(1, Math.min(CONTENT_LIMITS.days, spanDays(common.startsOn, common.endsOn))) : CONTENT_LIMITS.days;
    const amount = goal === 'days' ? count('count', 1, longest) : count('count', CONTENT_LIMITS.steps.min, CONTENT_LIMITS.steps.max);
    const points = count('points', 0, CONTENT_LIMITS.points);
    const item = p.item === null || p.item === undefined || p.item === '' ? null : typeof p.item === 'string' && /^[a-z0-9-]{1,40}$/.test(p.item) ? p.item : undefined;
    if (item === undefined) errors.item = 'ごほうびの ものを えらびなおしてください';
    if (points === 0 && item === null) errors.points ??= 'ポイントか ものの どちらかを 決めてください';
    body = { ...common, goal, count: amount, points, item: item ?? null };
  }
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, body: body as BodyOf[K] };
}

/** その日に 出してよい 期間か */
export function inPeriod(body: Pick<Common, 'startsOn' | 'endsOn'>, today: string): boolean {
  return (body.startsOn === null || body.startsOn <= today) && (body.endsOn === null || today <= body.endsOn);
}

/** 利用者の アプリに 渡すか。おわった おだいも、達成した人が ごほうびを 受け取れる 間は 渡す（SQL の hoho.content_for_users と 同じ） */
export function forUsers(kind: ContentKind, body: Pick<Common, 'startsOn' | 'endsOn'>, today: string): boolean {
  if (inPeriod(body, today)) return true;
  return kind === 'quest' && body.endsOn !== null && body.endsOn < today && body.endsOn >= shiftDay(today, -CLAIM_DAYS);
}

// ---------- 利用者に 出ている もの ----------

export type LiveContent = {
  [K in ContentKind]: {
    id: string;
    kind: K;
    body: BodyOf[K];
    /** 特典：数に 限りが あるか・もう おわったか（残りの 数は 出さない。あおらないため） */
    limited: boolean;
    soldOut: boolean;
  };
}[ContentKind];
export type LiveAd = Extract<LiveContent, { kind: 'ad' }>;
export type LiveCoupon = Extract<LiveContent, { kind: 'coupon' }>;

/** 交換した 特典。body は 交換したときの 中身 */
export interface Redemption {
  id: string;
  code: string;
  cost: number;
  body: CouponBody;
  redeemedAt: string;
  usedAt: string | null;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isKind = (v: unknown): v is ContentKind => v === 'ad' || v === 'coupon' || v === 'quest';
const isTime = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));

/** サーバーから 来た 一覧を 読む。形の おかしい ものは 出さない（リンクも ここで もう一度 確かめる） */
export function parseLive(raw: unknown): LiveContent[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((c: unknown) => {
    if (!isObject(c) || typeof c.id !== 'string' || !isKind(c.kind)) return [];
    const checked = checkContent(c.kind, c.body);
    return checked.ok ? [{ id: c.id, kind: c.kind, body: checked.body, limited: c.limited === true, soldOut: c.soldOut === true } as LiveContent] : [];
  });
}

export function parseRedemption(raw: unknown): Redemption | null {
  if (!isObject(raw) || typeof raw.id !== 'string' || typeof raw.code !== 'string' || !isCount(raw.cost, 1, CONTENT_LIMITS.cost) || !isTime(raw.redeemedAt)) return null;
  const checked = checkContent('coupon', raw.body);
  if (!checked.ok) return null;
  return { id: raw.id, code: raw.code, cost: raw.cost, body: checked.body, redeemedAt: raw.redeemedAt, usedAt: isTime(raw.usedAt) ? raw.usedAt : null };
}
export const parseRedemptions = (raw: unknown): Redemption[] => (Array.isArray(raw) ? raw.map(parseRedemption).filter((r): r is Redemption => r !== null) : []);

/** ホームの 広告枠に 出す 1つ。日ごとに かわるだけで、だれが 何を 見たかは 使わない・残さない */
export function pickAd(contents: readonly LiveContent[], today: string): LiveAd | null {
  const ads = contents.filter((c): c is LiveAd => c.kind === 'ad').sort((a, b) => (a.id < b.id ? -1 : 1));
  return ads.length === 0 ? null : ads[fnv1a(today) % ads.length];
}

/** おだいの 画面（lib/quests.ts の provideQuests）に 渡す 形 */
export function toQuests(contents: readonly LiveContent[]) {
  return contents.flatMap((c) => {
    if (c.kind !== 'quest' || !c.body.startsOn || !c.body.endsOn) return [];
    const { title, text, startsOn, endsOn, goal, count, points, item } = c.body;
    return [
      {
        id: c.id,
        title,
        note: text,
        start: startsOn,
        end: endsOn,
        goal: goal === 'days' ? { kind: 'days' as const, days: count } : { kind: 'steps' as const, steps: count },
        reward: item && itemDef(item) ? { points, item } : { points },
      },
    ];
  });
}

// ---------- 運営者の 画面 ----------

export interface AdminContent {
  id: string;
  kind: ContentKind;
  draft: ContentBody;
  rev: number;
  live: ContentBody | null;
  liveRev: number | null;
  stoppedAt: string | null;
  updatedAt: string;
  redeemed: number;
  used: number;
}

export function parseAdminContent(raw: unknown): AdminContent | null {
  if (!isObject(raw) || typeof raw.id !== 'string' || !isKind(raw.kind) || !isCount(raw.rev, 1, 2_147_483_647)) return null;
  const draft = checkContent(raw.kind, raw.draft);
  const live = raw.live === null || raw.live === undefined ? null : checkContent(raw.kind, raw.live);
  if (!draft.ok || (live && !live.ok)) return null;
  const num = (v: unknown) => (isCount(v, 0, 2_147_483_647) ? v : 0);
  return {
    id: raw.id,
    kind: raw.kind,
    draft: draft.body,
    rev: raw.rev,
    live: live?.ok ? live.body : null,
    liveRev: live && typeof raw.liveRev === 'number' ? raw.liveRev : null,
    stoppedAt: isTime(raw.stoppedAt) ? raw.stoppedAt : null,
    updatedAt: isTime(raw.updatedAt) ? raw.updatedAt : new Date(0).toISOString(),
    redeemed: num(raw.redeemed),
    used: num(raw.used),
  };
}

export type ContentStatus = 'draft' | 'waiting' | 'live' | 'over' | 'stopped';
export const STATUS_LABEL: Record<ContentStatus, string> = {
  draft: '下書き',
  waiting: '公開ずみ（はじまる前）',
  live: '公開中',
  over: '期間が おわりました',
  stopped: '止めています',
};
export function contentStatus(item: Pick<AdminContent, 'live' | 'stoppedAt'>, today: string): ContentStatus {
  if (item.live === null) return 'draft';
  if (item.stoppedAt !== null) return 'stopped';
  if (item.live.startsOn !== null && today < item.live.startsOn) return 'waiting';
  if (item.live.endsOn !== null && item.live.endsOn < today) return 'over';
  return 'live';
}
/** 公開した あとに 直して、まだ 公開していない 中身が あるか */
export const hasUnpublished = (item: Pick<AdminContent, 'live' | 'rev' | 'liveRev'>): boolean => item.live !== null && item.rev !== item.liveRev;

/** 期間の 文。例：12月1日から 12月24日まで */
export function periodText(body: Pick<Common, 'startsOn' | 'endsOn'>): string | null {
  const day = (key: string) => `${Number(key.slice(5, 7))}月${Number(key.slice(8, 10))}日`;
  if (body.startsOn && body.endsOn) return `${day(body.startsOn)}から ${day(body.endsOn)}まで`;
  if (body.endsOn) return `${day(body.endsOn)}まで`;
  if (body.startsOn) return `${day(body.startsOn)}から`;
  return null;
}

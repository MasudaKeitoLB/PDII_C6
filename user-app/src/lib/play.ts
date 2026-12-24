// サブMVPの 遊びの記録（ポイントの 出入り・持ちもの・着がえ・スタンプ・称号・おだい・使い方・お知らせ）。
// 2つの端末の 記録を 合わせても 消えたり 二重に なったり しないように、「id つきの できごとを ためて、
// 合わせるときは id ごとに 1つに する」形で 持つ。計算で 出せるもの（残りの ポイント・持っている数）は 保存しない。
// このファイルは React・絵・保存を 知らない（node --test で そのまま 読む）。

import type { AppUser } from './types.ts';

/** ポイントを 使った／もらった 記録。敵を たおして たまる分（game.points）は ここには 入れない */
export interface PointEntry {
  id: string;
  at: string;
  kind: 'gacha' | 'coupon' | 'bonus';
  /** 使ったら マイナス、もらったら プラス */
  points: number;
  /** 何に 使ったか（ガチャの id・特典の id・おだいの id など） */
  ref: string;
}

/** ものを 手に入れた 記録 */
export interface ItemGain {
  id: string;
  at: string;
  item: string;
  from: 'gacha' | 'drop' | 'quest' | 'stamp' | 'title' | 'zukan';
}

/** 着ている もの。null は はじめの すがた */
export interface Look {
  hat: string | null;
  cloth: string | null;
  tool: string | null;
  changedAt: string | null;
}

/** お知らせの 設定（S-12）。はじめは すべて 切 */
export interface NoticePrefs {
  goal: boolean;
  quest: boolean;
  thanks: boolean;
  changedAt: string | null;
}

export interface PlayState {
  v: 1;
  points: PointEntry[];
  gains: ItemGain[];
  look: Look;
  /** 目標を 達成した日（日付 → 達成した日時）（S-15） */
  stamps: Record<string, string>;
  /** もらった 称号（称号の id → もらった日時）（S-17） */
  titles: Record<string, string>;
  /** ごほうびを 受け取った おだい（おだいの id → 受け取った日時）（S-02） */
  quests: Record<string, string>;
  /** 使い方を 見おわった 日時（S-01） */
  tutorialAt: string | null;
  notices: NoticePrefs;
}

export function newPlay(): PlayState {
  return {
    v: 1,
    points: [],
    gains: [],
    look: { hat: null, cloth: null, tool: null, changedAt: null },
    stamps: {},
    titles: {},
    quests: {},
    tutorialAt: null,
    notices: { goal: false, quest: false, thanks: false, changedAt: null },
  };
}

const EMPTY = newPlay();

/** その人の 遊びの記録。まだ 無い人（前の版の 記録）は 空の ものとして あつかう */
export function playOf(user: Pick<AppUser, 'play'>): PlayState {
  return user.play ?? EMPTY;
}

/** 残りの ポイント。game.points は 敵を たおして ためた 合計（使っても へらない）。足りなくなっても 0 より 下は 見せない */
function balance(play: PlayState, earned: number): number {
  return Math.max(0, play.points.reduce((sum, e) => sum + e.points, earned));
}

/** 使える ポイント。別の端末で 同時に 使って 足りなくなっても 0 より 下は 見せない */
export function pointBalance(user: Pick<AppUser, 'play' | 'game'>): number {
  return balance(playOf(user), user.game.points);
}

/** 持っている数（ものの id → 数） */
export function itemCounts(play: Pick<PlayState, 'gains'>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const g of play.gains) counts[g.item] = (counts[g.item] ?? 0) + 1;
  return counts;
}

// ---------- 記録を 足す ----------

export interface PointUse {
  /** この 1回の 使い道の id。同じ id では 2回 使わない（二度押し・やりなおしで 2回 へらないように） */
  id: string;
  at: string;
  kind: 'gacha' | 'coupon';
  /** 使う ポイント（0以上の 整数） */
  cost: number;
  ref: string;
}

/**
 * ポイントを 使う。へらすのは かならず ここを 通す（足りるときだけ 使える 決まりを 1か所で 守る）。
 * 足りない・同じ id で もう 使った・数が おかしい ときは null を 返し、何も 変えない。
 * earned：敵を たおして ためた 合計（user.game.points）
 */
export function spendPoints(play: PlayState, earned: number, use: PointUse): PlayState | null {
  if (!Number.isInteger(use.cost) || use.cost < 0) return null;
  if (play.points.some((e) => e.id === use.id)) return null;
  if (balance(play, earned) < use.cost) return null;
  return { ...play, points: [...play.points, { id: use.id, at: use.at, kind: use.kind, points: 0 - use.cost, ref: use.ref }] };
}

/** ポイントを もらう。同じ id では 1回だけ */
export function addBonus(play: PlayState, bonus: Omit<PointEntry, 'kind'>): PlayState {
  if (!Number.isInteger(bonus.points) || bonus.points <= 0 || play.points.some((e) => e.id === bonus.id)) return play;
  return { ...play, points: [...play.points, { ...bonus, kind: 'bonus' }] };
}

/** ものを 手に入れる。同じ id の できごとでは 1つだけ */
export function addGains(play: PlayState, gains: readonly ItemGain[]): PlayState {
  const known = new Set(play.gains.map((g) => g.id));
  const fresh = gains.filter((g) => !known.has(g.id) && known.add(g.id));
  return fresh.length === 0 ? play : { ...play, gains: [...play.gains, ...fresh] };
}

/** 着がえる。item が null なら はじめの すがたに もどす。持っていない ものは 着けられない */
export function wear(play: PlayState, slot: 'hat' | 'cloth' | 'tool', item: string | null, at: string): PlayState {
  if (play.look[slot] === item || (item !== null && !play.gains.some((g) => g.item === item))) return play;
  return { ...play, look: { ...play.look, [slot]: item, changedAt: at } };
}

// ---------- 2つの端末の 記録を 合わせる ----------

/** 日時が 読めなかった 記録に 入れる 日時。合わせるときは 日時の わかる ほうを 残す */
export const UNKNOWN_AT = new Date(0).toISOString();

/** 日時を くらべる数。書き方（Z・+09:00）が ちがっても 同じ時刻は 同じ数。わからない 日時は いちばん あと */
const time = (at: string): number => Date.parse(at) || Infinity;
/** 中身を くらべる 文字（項目の 順番に よらない） */
const text = (v: object): string => JSON.stringify(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)));
const order = (a: string | number, b: string | number): number => (a < b ? -1 : a > b ? 1 : 0);

/** 日時の 早い順。同じ 日時は id、それも 同じなら 中身で 決める（どちらの 端末で 合わせても 同じ 並びに するため） */
const byTime = <T extends { id: string; at: string }>(x: T, y: T): number => order(time(x.at), time(y.at)) || order(x.id, y.id) || order(text(x), text(y));

/** id ごとに 1つに して、日時の 早い順に ならべる。同じ id で 中身が ちがうときは 早いほうを 残す */
const byId = <T extends { id: string; at: string }>(entries: readonly T[]): T[] => {
  const all = new Map<string, T>();
  for (const e of [...entries].sort(byTime)) if (!all.has(e.id)) all.set(e.id, e);
  return [...all.values()];
};
/** 同じ 日・称号・おだいは 早いほうの 日時を 残す */
const earlier = (a: string, b: string): string => ((order(time(a), time(b)) || order(a, b)) <= 0 ? a : b);
const earliest = (a: Record<string, string>, b: Record<string, string>): Record<string, string> => {
  const all = new Map(Object.entries(a));
  for (const [k, at] of Object.entries(b)) {
    const known = all.get(k);
    all.set(k, known === undefined ? at : earlier(known, at));
  }
  return Object.fromEntries([...all].sort(([x], [y]) => order(x, y)));
};
/** あとで 変えた ほう。同じ 日時なら 中身で 決める */
const newer = <T extends { changedAt: string | null }>(a: T, b: T): T => {
  const at = (v: T) => (v.changedAt === null ? 0 : Date.parse(v.changedAt) || 0);
  return (order(at(b), at(a)) || order(text(b), text(a))) > 0 ? b : a;
};

/** 2つの端末の 記録を 合わせる。順番を 入れかえても、くり返しても 同じ 結果に なる */
export function mergePlay(a: PlayState, b: PlayState): PlayState {
  return {
    v: 1,
    points: byId([...a.points, ...b.points]),
    gains: byId([...a.gains, ...b.gains]),
    look: newer(a.look, b.look),
    stamps: earliest(a.stamps, b.stamps),
    titles: earliest(a.titles, b.titles),
    quests: earliest(a.quests, b.quests),
    tutorialAt: a.tutorialAt === null ? b.tutorialAt : b.tutorialAt === null ? a.tutorialAt : earlier(a.tutorialAt, b.tutorialAt),
    notices: newer(a.notices, b.notices),
  };
}

// ---------- 保存した記録を 直す ----------

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isId = (v: unknown): v is string => typeof v === 'string' && v !== '';
/** 日時を 同じ 書き方に そろえる。読めなければ null */
const isoOrNull = (v: unknown): string | null => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);

/** 本当に ある 日付（YYYY-MM-DD）か */
export function isDayKey(key: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(key) && isoOrNull(`${key}T00:00:00Z`)?.slice(0, 10) === key;
}

const POINT_KINDS: readonly unknown[] = ['gacha', 'coupon', 'bonus'] satisfies PointEntry['kind'][];
const GAIN_FROMS: readonly unknown[] = ['gacha', 'drop', 'quest', 'stamp', 'title', 'zukan'] satisfies ItemGain['from'][];

function normalizePoint(raw: unknown): PointEntry[] {
  if (!isObject(raw) || !isId(raw.id) || !POINT_KINDS.includes(raw.kind) || !Number.isInteger(raw.points)) return [];
  const kind = raw.kind as PointEntry['kind'];
  const points = raw.points as number;
  // 使った 記録で ふえる・もらった 記録で へる ものは こわれている
  if (kind === 'bonus' ? points < 0 : points > 0) return [];
  return [{ id: raw.id, at: isoOrNull(raw.at) ?? UNKNOWN_AT, kind, points, ref: typeof raw.ref === 'string' ? raw.ref : '' }];
}

function normalizeGain(raw: unknown): ItemGain[] {
  if (!isObject(raw) || !isId(raw.id) || !isId(raw.item) || !GAIN_FROMS.includes(raw.from)) return [];
  return [{ id: raw.id, at: isoOrNull(raw.at) ?? UNKNOWN_AT, item: raw.item, from: raw.from as ItemGain['from'] }];
}

/** しるし（id か 日付 → 日時）の 表。日時だけが こわれているときは、もらった こと自体は 残す */
function normalizeMarks(raw: unknown, valid: (key: string) => boolean, lost: (key: string) => string): Record<string, string> {
  if (!isObject(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw)
      .filter(([key]) => valid(key))
      .sort(([a], [b]) => order(a, b))
      .map(([key, at]) => [key, isoOrNull(at) ?? lost(key)]),
  );
}

/**
 * 保存した 遊びの記録を いまの形に 直す。こわれた 所だけを 捨て、正しい 分は 残す（2回 通しても 同じ 結果）。
 * 日時だけが 読めない ものは 捨てずに UNKNOWN_AT を 入れる（手に入れた もの・ポイントを なくさないため）
 */
export function normalizePlay(raw: unknown): PlayState {
  if (!isObject(raw)) return newPlay();
  const look = isObject(raw.look) ? raw.look : {};
  const notices = isObject(raw.notices) ? raw.notices : {};
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const worn = (v: unknown) => (isId(v) ? v : null);
  return {
    v: 1,
    points: byId(list(raw.points).flatMap(normalizePoint)),
    gains: byId(list(raw.gains).flatMap(normalizeGain)),
    look: { hat: worn(look.hat), cloth: worn(look.cloth), tool: worn(look.tool), changedAt: isoOrNull(look.changedAt) },
    stamps: normalizeMarks(raw.stamps, isDayKey, (key) => `${key}T00:00:00.000Z`),
    titles: normalizeMarks(raw.titles, isId, () => UNKNOWN_AT),
    quests: normalizeMarks(raw.quests, isId, () => UNKNOWN_AT),
    tutorialAt: isoOrNull(raw.tutorialAt),
    notices: { goal: notices.goal === true, quest: notices.quest === true, thanks: notices.thanks === true, changedAt: isoOrNull(notices.changedAt) },
  };
}

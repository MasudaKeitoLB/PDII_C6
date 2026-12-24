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

/** 使える ポイント。別の端末で 同時に 使って 足りなくなっても 0 より 下は 見せない */
export function pointBalance(user: Pick<AppUser, 'play' | 'game'>): number {
  return Math.max(0, playOf(user).points.reduce((sum, e) => sum + e.points, user.game.points));
}

/** 持っている数（ものの id → 数） */
export function itemCounts(play: PlayState): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const g of play.gains) counts[g.item] = (counts[g.item] ?? 0) + 1;
  return counts;
}

const byId = <T extends { id: string; at: string }>(a: readonly T[], b: readonly T[]): T[] => {
  const all = new Map<string, T>();
  for (const e of [...a, ...b]) if (!all.has(e.id)) all.set(e.id, e);
  return [...all.values()].sort((x, y) => (x.at < y.at ? -1 : x.at > y.at ? 1 : x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
};
/** 同じ 日・称号・おだいは 早いほうの 日時を 残す */
const earliest = (a: Record<string, string>, b: Record<string, string>): Record<string, string> => {
  const out = { ...a };
  for (const [k, at] of Object.entries(b)) if (!(k in out) || at < out[k]) out[k] = at;
  return out;
};
const newer = <T extends { changedAt: string | null }>(a: T, b: T): T => ((b.changedAt ?? '') > (a.changedAt ?? '') ? b : a);

/** 2つの端末の 記録を 合わせる。順番を 入れかえても、くり返しても 同じ 結果に なる */
export function mergePlay(a: PlayState, b: PlayState): PlayState {
  return {
    v: 1,
    points: byId(a.points, b.points),
    gains: byId(a.gains, b.gains),
    look: newer(a.look, b.look),
    stamps: earliest(a.stamps, b.stamps),
    titles: earliest(a.titles, b.titles),
    quests: earliest(a.quests, b.quests),
    tutorialAt: a.tutorialAt === null ? b.tutorialAt : b.tutorialAt === null ? a.tutorialAt : a.tutorialAt < b.tutorialAt ? a.tutorialAt : b.tutorialAt,
    notices: newer(a.notices, b.notices),
  };
}

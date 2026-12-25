// 図鑑（S-16）の 計算。会った敵は game.seen、手に入れたものは play.gains から 出す（図鑑だけの 記録は 持たない）。
// 図鑑を そろえた ときの ごほうび（世界観.md 6章）は、道の ふつう 12体の「かざり糸」と、98体の「てまりの つえ」だけ 作る。
// このファイルは React・絵・保存を 知らない（node --test で そのまま 読む）。

import { AREAS } from '../data/areas.ts';
import { ENEMIES, type EnemyDef } from '../data/enemies.ts';
import type { PlayState } from './play.ts';
import type { GameState } from './types.ts';

type Seen = GameState['seen'];

/** 図鑑の ページ：七つの道と、年こしの峠 */
export type ZukanPage = EnemyDef['area'];
export const ZUKAN_PAGES: readonly ZukanPage[] = [1, 2, 3, 4, 5, 6, 7, 'end'];

const ENEMY_LIST: readonly EnemyDef[] = ENEMIES;
const metCount = (seen: Seen, def: EnemyDef) => seen[def.id as keyof Seen] ?? 0;

export function pageEnemies(page: ZukanPage): EnemyDef[] {
  return ENEMY_LIST.filter((e) => e.area === page);
}

export interface ZukanCount {
  met: number;
  total: number;
}

const countOf = (list: readonly EnemyDef[], seen: Seen): ZukanCount => ({ met: list.filter((e) => metCount(seen, e) > 0).length, total: list.length });

export function pageCount(page: ZukanPage, seen: Seen): ZukanCount {
  return countOf(pageEnemies(page), seen);
}
export function allCount(seen: Seen): ZukanCount {
  return countOf(ENEMY_LIST, seen);
}
export function rareCount(seen: Seen): ZukanCount {
  return countOf(
    ENEMY_LIST.filter((e) => e.kind === 'rare'),
    seen,
  );
}

export interface ZukanReward {
  /** 受け取った 記録（play.gains）の id */
  gainId: string;
  /** もらえる もの（data/items.ts の id） */
  item: string;
  /** 表に まだ 無い ときの 名前 */
  itemName: string;
  met: number;
  total: number;
  /** そろったか */
  done: boolean;
  /** 受け取ったか */
  got: boolean;
}

/** 道の 色の かざり糸（一の道から 順に） */
const ROAD_THREADS: readonly { item: string; name: string }[] = [
  { item: 'hat-sakura', name: 'さくらの かざり糸' },
  { item: 'hat-wakakusa', name: 'わかくさの かざり糸' },
  { item: 'hat-akane', name: 'あかねの かざり糸' },
  { item: 'hat-sora', name: 'そらの かざり糸' },
  { item: 'hat-kogane', name: 'こがねの かざり糸' },
  { item: 'hat-ai', name: 'あいの かざり糸' },
  { item: 'hat-fuji', name: 'ふじの かざり糸' },
];

const reward = (gainId: string, item: string, itemName: string, count: ZukanCount, play: PlayState): ZukanReward => ({
  gainId,
  item,
  itemName,
  ...count,
  done: count.met >= count.total,
  got: play.gains.some((g) => g.id === gainId),
});

/** 1つの道の ふつう 12体を そろえた ごほうび。年こしの峠には 無い */
export function roadReward(page: ZukanPage, seen: Seen, play: PlayState): ZukanReward | null {
  if (page === 'end') return null;
  const thread = ROAD_THREADS[page - 1];
  const normals = pageEnemies(page).filter((e) => e.kind === 'normal');
  return reward(`zukan:road-${page}`, thread.item, thread.name, countOf(normals, seen), play);
}

/** 七つの道 98体を そろえた ごほうび */
export function allRoadsReward(seen: Seen, play: PlayState): ZukanReward {
  const roads = ENEMY_LIST.filter((e) => e.area !== 'end');
  return reward('zukan:98', 'tool-temari', 'てまりの つえ', countOf(roads, seen), play);
}

export function zukanRewards(seen: Seen, play: PlayState): ZukanReward[] {
  return [...AREAS.map((a) => roadReward(a.no as ZukanPage, seen, play)!), allRoadsReward(seen, play)];
}

/** そろったが まだ 受け取っていない ごほうびの 数 */
export function claimableZukan(seen: Seen, play: PlayState): number {
  return zukanRewards(seen, play).filter((r) => r.done && !r.got).length;
}

/** ごほうびを 受け取る。そろっていない・もう 受け取った ときは 同じ play を 返す */
export function claimZukan(play: PlayState, seen: Seen, gainId: string, at: Date): PlayState {
  const r = zukanRewards(seen, play).find((x) => x.gainId === gainId);
  if (!r || !r.done || r.got) return play;
  return { ...play, gains: [...play.gains, { id: gainId, at: at.toISOString(), item: r.item, from: 'zukan' }] };
}

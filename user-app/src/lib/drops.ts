// 落としもの（S-08）。敵を たおすと、ときどき ものが 手に入る。
// 何が 出るかは「種（人ごと）＋巡り＋その巡りで 何体目か」だけで 決まる。別の端末で 同じ所を 歩いても 同じものに なり、
// 記録の id も 同じ（drop:<巡り>:<何体目>）なので、記録を 合わせると 1つだけに なる。
// このファイルは React・絵・保存を 知らない（node --test で そのまま 読む）。

import { ITEMS, type ItemDef } from '../data/items.ts';
import { AREA_STEPS, END_BOSSES, LAP_STEPS, ROAD_STEPS, STEPS_PER_ENEMY, enemyDef } from './game.ts';
import type { ItemGain } from './play.ts';
import { mulberry32, subSeed } from './random.ts';
import type { EnemyId, GameState } from './types.ts';

/** ふつうの敵が 落とす 確率（案）。1日 5,000歩（敵 6〜7体）で 1〜2個。レア・ボスは かならず 落とす */
export const DROP_RATE = 0.2;
/** 出やすさごとの 重み（案）。レア・ボスからは めずらしいものが 出やすい */
const WEIGHT: Record<ItemDef['rarity'], number> = { 1: 6, 2: 3, 3: 1 };
const WEIGHT_SPECIAL: Record<ItemDef['rarity'], number> = { 1: 1, 2: 3, 3: 6 };

const ALL_ITEMS: readonly ItemDef[] = ITEMS;

const ROAD_ENEMIES = ROAD_STEPS / STEPS_PER_ENEMY;

/** その巡りで pos 歩 進むまでに たおした 敵の 数（ボスも 数える）。game.ts の walk が たおす 順と 同じ */
export function defeatsUpTo(pos: number): number {
  const p = Math.max(0, pos);
  if (p < LAP_STEPS) {
    const inArea = p % AREA_STEPS;
    return Math.floor(p / AREA_STEPS) * (ROAD_ENEMIES + 1) + Math.min(ROAD_ENEMIES, Math.floor(inArea / STEPS_PER_ENEMY));
  }
  let bossEnd = LAP_STEPS;
  let bosses = 0;
  for (const b of END_BOSSES) {
    bossEnd += b.steps;
    if (p >= bossEnd) bosses += 1;
  }
  return (LAP_STEPS / AREA_STEPS) * (ROAD_ENEMIES + 1) + Math.floor((p - LAP_STEPS) / STEPS_PER_ENEMY) + bosses;
}

/** その巡りの no体目（1から）の 敵が 落とす もの。落とさなければ null */
export function dropOf(seed: number, lap: number, no: number, enemy: EnemyId, items: readonly ItemDef[] = ALL_ITEMS): ItemDef | null {
  const { area, kind } = enemyDef(enemy);
  // その敵の 道の もの。道が 決まっていない ものは どこでも 出る。年こしの ボスは どの道の ものも 落とす
  const pool = items.filter((i) => i.from.includes('drop') && (i.area === undefined || area === 'end' || i.area === area));
  const rand = mulberry32(subSeed(seed, lap, 'drop', no));
  if (pool.length === 0 || (kind === 'normal' && rand() >= DROP_RATE)) return null;
  const weight = kind === 'normal' ? WEIGHT : WEIGHT_SPECIAL;
  let at = rand() * pool.reduce((sum, i) => sum + weight[i.rarity], 0);
  return pool.find((i) => (at -= weight[i.rarity]) < 0) ?? pool[pool.length - 1];
}

/** 歩く 前と 後の ゲームの記録から、その間に たおした 敵の 落としものを 出す（before → walk → after） */
export function dropsBetween(before: GameState, after: GameState, at: string, items: readonly ItemDef[] = ALL_ITEMS): ItemGain[] {
  const enemies = after.pending?.enemies.slice(before.pending?.enemies.length ?? 0) ?? [];
  const first = defeatsUpTo(before.pos) + 1;
  return enemies.flatMap((enemy, i) => {
    const item = dropOf(after.seed, after.lap, first + i, enemy, items);
    return item ? [{ id: `drop:${after.lap}:${first + i}`, at, item: item.id, from: 'drop' as const }] : [];
  });
}

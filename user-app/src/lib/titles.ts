// 称号（S-17）の 計算。もらえるかは 記録（歩数・会った敵・スタンプ）から 毎回 計算し、もらった日時だけを 残す。
// 一度 もらったものは、あとで 条件や 記録が 変わっても 消えない。
// このファイルは React・絵・保存を 知らない（node --test で そのまま 読む）。

import { AREAS } from '../data/areas.ts';
import { TITLES, type TitleDef, type TitleRule } from '../data/titles.ts';
import { stampDays } from './goalDays.ts';
import { playOf, type PlayState } from './play.ts';
import { shiftDay, WALKED_DAY_STEPS } from './quests.ts';
import type { AppUser } from './types.ts';

type TitleUser = Pick<AppUser, 'days' | 'game' | 'play' | 'dailyGoalSteps' | 'dayGoals'>;

/** 休んだ あとに また 歩いた 回数（歩いた日の 前の日が 休みで、それより 前にも 歩いた日が ある） */
export function restedCount(days: Readonly<Record<string, number>>): number {
  const walked = Object.keys(days)
    .filter((k) => days[k] >= WALKED_DAY_STEPS)
    .sort();
  return walked.filter((day, i) => i > 0 && walked[i - 1] !== shiftDay(day, -1)).length;
}

/** 条件の いまの 数と、もらえる 数 */
export function titleProgress(rule: TitleRule, user: TitleUser): { value: number; target: number } {
  const { days, game } = user;
  switch (rule.kind) {
    case 'days': {
      const min = rule.min ?? WALKED_DAY_STEPS;
      return { value: Object.values(days).filter((n) => n >= min).length, target: rule.days };
    }
    case 'total':
      return { value: Math.max(game.totalSteps, Object.values(days).reduce((a, b) => a + b, 0)), target: rule.steps };
    case 'rested':
      return { value: restedCount(days), target: rule.times };
    case 'met':
      return { value: Object.values(game.seen).filter((n) => (n ?? 0) > 0).length, target: rule.kinds };
    case 'rare':
      return { value: AREAS.filter((a) => (game.seen[a.rare] ?? 0) > 0).length, target: rule.kinds };
    case 'roads':
      return { value: AREAS.filter((a) => (game.seen[a.boss] ?? 0) > 0).length, target: rule.roads };
    case 'stamps':
      return { value: stampDays(user).length, target: rule.stamps };
  }
}

export interface TitleState {
  def: TitleDef;
  /** もらった 日時。もらえるが まだ 残していない ときは null */
  at: string | null;
  earned: boolean;
  value: number;
  target: number;
}

/** 表の 順に、もらったか・いま どれくらいか */
export function titleStates(user: TitleUser): TitleState[] {
  const { titles } = playOf(user);
  return TITLES.map((def) => {
    const { value, target } = titleProgress(def.rule, user);
    const at = titles[def.id] ?? null;
    return { def, at, earned: at !== null || value >= target, value, target };
  });
}

/** もらえるように なったが、まだ 見ていない 称号 */
export function newTitles(user: TitleUser): TitleDef[] {
  return titleStates(user)
    .filter((t) => t.earned && t.at === null)
    .map((t) => t.def);
}

/** もらった 称号と、いっしょに もらえる ものを 残す。前に もらったものの 日時は 変えない。ふえなければ 同じ play を 返す */
export function keepTitles(play: PlayState, ids: readonly string[], at: Date): PlayState {
  const fresh = ids.filter((id) => !(id in play.titles));
  if (fresh.length === 0) return play;
  const iso = at.toISOString();
  const gains = TITLES.flatMap(({ id, item }) => {
    const gainId = `title:${id}`;
    return item && fresh.includes(id) && !play.gains.some((g) => g.id === gainId) ? [{ id: gainId, at: iso, item, from: 'title' as const }] : [];
  });
  return {
    ...play,
    titles: { ...play.titles, ...Object.fromEntries(fresh.map((id) => [id, iso])) },
    gains: gains.length > 0 ? [...play.gains, ...gains] : play.gains,
  };
}

const comma = (n: number) => n.toLocaleString('en-US');
/** 条件の 数の 言い方 */
const UNIT: Record<TitleRule['kind'], string> = { days: '日', total: '歩', rested: '回', met: 'しゅるい', rare: 'しゅるい', roads: 'つ', stamps: '日' };

/** いま どれくらいか（例：いま 4日 ／ 7日）。「あと ○日」とは 言わず、せかさない */
export function titleProgressText(t: Pick<TitleState, 'def' | 'value' | 'target'>): string {
  const unit = UNIT[t.def.rule.kind];
  return `いま ${comma(Math.min(t.value, t.target))}${unit} ／ ${comma(t.target)}${unit}`;
}

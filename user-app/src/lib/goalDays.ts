// 日ごとの「目標」と「達成」（M-09・S-15）。毎日の スタンプ・記録の ★・続いた日数・平均の 計算を 1か所に まとめる。
// 決まり
// - その日の 目標は dayGoals に 残す。あとで 目標を 変えても、過ぎた日の「達成」は 変わらない
// - 目標に 届いた ときに スタンプを 1回だけ 押す。押した スタンプは、その日の うちに 目標を 上げても 消えない
// - 目標を 下げたら、その日の 歩数が もう 届いていれば その場で 押す（ホームの「達成しました」と そろえる）。過ぎた日には 押さない
// 日付は dates.ts と 同じ、端末の時刻の「YYYY-MM-DD」。このファイルは React を 知らない（node --test で そのまま 読む）。

import { addDays, dayKey, startOfDay } from './dates.ts';
import { isDayKey, playOf } from './play.ts';
import type { AppUser } from './types.ts';

type GoalUser = Pick<AppUser, 'days' | 'dailyGoalSteps' | 'dayGoals' | 'play'>;

/** その日の 目標歩数。記録が 無い日（前の版の 記録）は いまの目標 */
export function goalOn(user: GoalUser, key: string): number {
  return user.dayGoals?.[key] ?? user.dailyGoalSteps;
}

/** その日の 目標を 達成したか。スタンプを 押した日か、歩数が その日の 目標に 届いている日 */
export function reachedOn(user: GoalUser, key: string): boolean {
  const steps = user.days[key] ?? 0;
  return playOf(user).stamps[key] !== undefined || (steps > 0 && steps >= goalOn(user, key));
}

/** スタンプが ある日（こよみの 花まる・スタンプの 称号の 数）。スタンプが できる 前に 達成した日も 入れる */
export function stampDays(user: GoalUser): string[] {
  const keys = new Set([...Object.keys(user.days), ...Object.keys(playOf(user).stamps)]);
  return [...keys].filter((key) => reachedOn(user, key)).sort();
}

/** その日の 目標に 届いていれば スタンプを 押す。もう 押してあれば 何も 変えない */
export function pressStamp<T extends GoalUser>(user: T, at: Date): T {
  const key = dayKey(at);
  const play = playOf(user);
  if (play.stamps[key] !== undefined || !reachedOn(user, key)) return user;
  return { ...user, play: { ...play, stamps: { ...play.stamps, [key]: at.toISOString() } } };
}

/** 目標を 変える。過ぎた日には 変える前の 目標を 残し、今日の 目標だけを 新しくする */
export function withGoal<T extends GoalUser>(user: T, steps: number, at: Date): T {
  const past = Object.fromEntries(Object.keys(user.days).map((key) => [key, user.dailyGoalSteps]));
  return pressStamp({ ...user, dailyGoalSteps: steps, dayGoals: { ...past, ...user.dayGoals, [dayKey(at)]: steps } }, at);
}

/** 保存した 日ごとの 目標を 直す。日付と 数が 正しい 分だけ 残す */
export function normalizeDayGoals(raw: unknown): Record<string, number> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).filter(([key, goal]) => isDayKey(key) && Number.isInteger(goal) && goal > 0));
}

/** 続いた日数。今日が まだ なら きのうまでで 数える（今日は これから 歩けるので、途切れた ことに しない） */
export function streakDays(user: GoalUser, today: Date): number {
  let day = startOfDay(today);
  if (!reachedOn(user, dayKey(day))) day = addDays(day, -1);
  let count = 0;
  while (reachedOn(user, dayKey(day))) {
    count += 1;
    day = addDays(day, -1);
  }
  return count;
}

/** こよみの 1か月分の 日（1日から 月末まで） */
export function monthDays(year: number, month: number): Date[] {
  return Array.from({ length: new Date(year, month + 1, 0).getDate() }, (_, i) => new Date(year, month, i + 1));
}

/** はじめての 記録が ある月（スタンプの こよみを もどせる いちばん 前の月）の 1日 */
export function firstMonth(user: GoalUser & Pick<AppUser, 'registeredAt'>, today: Date): Date {
  const registered = new Date(user.registeredAt);
  const keys = [...Object.keys(user.days), ...Object.keys(playOf(user).stamps), dayKey(today)];
  if (!Number.isNaN(registered.getTime())) keys.push(dayKey(registered));
  const [year, month] = keys.reduce((a, b) => (a < b ? a : b)).split('-').map(Number);
  return new Date(year, month - 1, 1);
}

/**
 * 1日の平均の歩数。登録した日より 前の 日は 数に 入れない（登録した 初日に「1日の平均」が 小さく 出ないように）。
 * 登録より 前の 記録が あるとき（別の端末の 記録など）は、その日から 数える
 */
export function averageSteps(days: readonly { date: Date; steps: number }[], registeredAt: string): number {
  const registered = startOfDay(new Date(registeredAt));
  // 日時が 読めないときは どの日も「前」に ならないので、期間の すべての 日で 割る
  const first = days.findIndex((d) => d.steps > 0 || !(d.date < registered));
  const count = first < 0 ? 1 : days.length - first;
  return Math.round(days.reduce((sum, d) => sum + d.steps, 0) / Math.max(1, count));
}

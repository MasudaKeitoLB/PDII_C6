// 季節の おだい（S-02）の 計算。達成したかは 日ごとの 歩数（AppUser.days）から 毎回 計算し、保存するのは「受け取った」ことだけ。
// 表は data/quests.ts（毎年 くり返す）。運営者が 足した おだい（S-14）は provideQuests で 渡すと、同じ形に そろえて 混ざる。
// このファイルは React・絵・保存を 知らない（node --test で そのまま 読む）。

import { YEARLY_QUESTS, type QuestGoal, type QuestReward, type YearlyQuest } from '../data/quests.ts';
import { dayKey } from './dates.ts';
import type { PlayState } from './play.ts';

export type { QuestGoal, QuestReward } from '../data/quests.ts';

/** 年を つけた、本当の 期間の おだい。運営者が 足す おだいも この形（id は 重ならないもの） */
export interface Quest {
  /** 受け取った 記録の id に なる（例：toshikoshi-2026）。同じ おだいなら どの端末でも 同じ */
  id: string;
  title: string;
  note: string;
  /** はじまりと おわりの 日（YYYY-MM-DD。どちらの日も ふくむ） */
  start: string;
  end: string;
  goal: QuestGoal;
  reward: QuestReward;
}

/** 「歩いた日」と 数える 歩数（少しの 歩きでも 数える。スマホを 動かしただけの 日は 数えない） */
export const WALKED_DAY_STEPS = 100;
/** 期間が おわった あと、ごほうびを 受け取れる 日数（案） */
export const CLAIM_DAYS = 90;
/** 運営者の おだいの ポイントの 上限（入力の まちがいで 大きすぎる 数が 入らないように） */
export const MAX_QUEST_POINTS = 300;

const pad = (n: number) => String(n).padStart(2, '0');
const lastDayOf = (year: number, month: number) => new Date(year, month, 0).getDate();

/** 「月-日」に 年を つける。その月に 無い日は 月の さいごの日 */
function withYear(monthDay: string, year: number): string {
  const [m, d] = monthDay.split('-').map(Number);
  return `${year}-${pad(m)}-${pad(Math.min(d, lastDayOf(year, m)))}`;
}

/** 毎年の おだいを、year年に はじまる 期間の おだいに する */
export function questInYear(q: YearlyQuest, year: number): Quest {
  return {
    id: `${q.id}-${year}`,
    title: q.title,
    note: q.note,
    start: withYear(q.from, year),
    end: withYear(q.to, q.to < q.from ? year + 1 : year),
    goal: q.goal,
    reward: q.reward,
  };
}

/** YYYY-MM-DD の days日 あと（マイナスなら 前） */
export function shiftDay(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d + days));
}

// ---------- 運営者が 足した おだい ----------

const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && shiftDay(v, 0) === v;
const isCount = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= max;
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

function readGoal(raw: unknown): QuestGoal | null {
  const g = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  if (g.kind === 'steps' && isCount(g.steps, 1_000_000)) return { kind: 'steps', steps: g.steps };
  if (g.kind === 'days' && isCount(g.days, 366)) return isCount(g.min, 100_000) ? { kind: 'days', days: g.days, min: g.min } : { kind: 'days', days: g.days };
  return null;
}

/** サーバーなどから 来た おだいを 読む。こわれている もの・達成できない 日数の ものは null */
export function readQuest(raw: unknown): Quest | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const q = raw as Record<string, unknown>;
  const goal = readGoal(q.goal);
  const reward = (typeof q.reward === 'object' && q.reward !== null ? q.reward : {}) as Record<string, unknown>;
  if (!isText(q.id) || !isText(q.title) || !isDay(q.start) || !isDay(q.end) || q.end < q.start || !goal) return null;
  if (goal.kind === 'days' && shiftDay(q.start, goal.days - 1) > q.end) return null;
  const points = isCount(reward.points, MAX_QUEST_POINTS) ? reward.points : 0;
  const item = isText(reward.item) ? reward.item : undefined;
  if (points === 0 && !item) return null;
  return { id: q.id, title: q.title, note: typeof q.note === 'string' ? q.note : '', start: q.start, end: q.end, goal, reward: item ? { points, item } : { points } };
}

let provided: readonly Quest[] = [];
const listeners = new Set<() => void>();

/** 運営者が 足した おだいを 渡す（lib/content.ts から 呼ぶ）。前に 渡したものと 入れかわる */
export function provideQuests(list: readonly unknown[]): void {
  provided = list.map(readQuest).filter((q): q is Quest => q !== null);
  for (const fn of listeners) fn();
}
export function getProvidedQuests(): readonly Quest[] {
  return provided;
}
export function subscribeQuests(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

// ---------- いまの おだい ----------

/** today の 前後の おだいを ぜんぶ（年こしの ものも 入るように、前の年・今年・次の年）。早く おわる 順 */
export function allQuests(today: string, extra: readonly Quest[] = []): Quest[] {
  const year = Number(today.slice(0, 4));
  const byId = new Map<string, Quest>();
  for (const y of [year - 1, year, year + 1]) for (const q of YEARLY_QUESTS) byId.set(`${q.id}-${y}`, questInYear(q, y));
  // 同じ id なら もとの 表を 残す（受け取った 記録と 中身が ずれないように）
  for (const q of extra) if (!byId.has(q.id)) byId.set(q.id, q);
  return [...byId.values()].sort((a, b) => (a.end !== b.end ? (a.end < b.end ? -1 : 1) : a.start !== b.start ? (a.start < b.start ? -1 : 1) : a.id < b.id ? -1 : 1));
}

export interface QuestProgress {
  value: number;
  target: number;
  done: boolean;
}

/** どこまで 進んだか。期間の 中の 日だけを 数える（休んだ日が あっても へらない） */
export function questProgress(quest: Quest, days: Readonly<Record<string, number>>): QuestProgress {
  const { goal } = quest;
  const min = goal.kind === 'days' ? (goal.min ?? WALKED_DAY_STEPS) : 1;
  let value = 0;
  for (const [day, steps] of Object.entries(days)) {
    if (day < quest.start || day > quest.end || steps < min) continue;
    value += goal.kind === 'days' ? 1 : steps;
  }
  const target = goal.kind === 'days' ? goal.days : goal.steps;
  return { value, target, done: value >= target };
}

export interface QuestBoard {
  /** いまの おだい */
  active: Quest[];
  /** 期間は おわったが、ごほうびを まだ 受け取っていない おだい */
  waiting: Quest[];
  /** 受け取った おだい（期間が おわったもの。新しい順） */
  finished: Quest[];
  /** 次に はじまる おだい */
  next: Quest | null;
}

/**
 * 画面に 出す おだい。達成しないまま おわった おだいは 出さない（終わった ことを 責めない N-11）。
 */
export function questBoard(user: { days: Readonly<Record<string, number>>; play: PlayState }, today: string, extra: readonly Quest[] = []): QuestBoard {
  const all = allQuests(today, extra);
  const got = (q: Quest) => q.id in user.play.quests;
  const oldest = shiftDay(today, -CLAIM_DAYS);
  const ended = all.filter((q) => q.end < today && q.end >= oldest);
  const upcoming = all.filter((q) => q.start > today).sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  return {
    active: all.filter((q) => q.start <= today && today <= q.end),
    waiting: ended.filter((q) => !got(q) && questProgress(q, user.days).done),
    finished: ended.filter(got).reverse(),
    next: upcoming[0] ?? null,
  };
}

/** ごほうびを 受け取れる おだいの 数 */
export function claimableQuests(user: { days: Readonly<Record<string, number>>; play: PlayState }, today: string, extra: readonly Quest[] = []): number {
  const board = questBoard(user, today, extra);
  return board.waiting.length + board.active.filter((q) => !(q.id in user.play.quests) && questProgress(q, user.days).done).length;
}

/**
 * ごほうびを 受け取る。達成していない・もう 受け取った ときは 何も 変えない（同じ play を 返す）。
 * id は おだいで 決まるので、2つの端末で 受け取っても 合わせると 1つに なる
 */
export function claimQuest(play: PlayState, quest: Quest, days: Readonly<Record<string, number>>, at: Date): PlayState {
  if (quest.id in play.quests || !questProgress(quest, days).done) return play;
  const iso = at.toISOString();
  const id = `quest:${quest.id}`;
  const { points, item } = quest.reward;
  return {
    ...play,
    quests: { ...play.quests, [quest.id]: iso },
    points: points > 0 && !play.points.some((e) => e.id === id) ? [...play.points, { id, at: iso, kind: 'bonus', points, ref: quest.id }] : play.points,
    gains: item && !play.gains.some((g) => g.id === id) ? [...play.gains, { id, at: iso, item, from: 'quest' }] : play.gains,
  };
}

const monthDay = (key: string) => `${Number(key.slice(5, 7))}月${Number(key.slice(8, 10))}日`;

/** 期間の 言い方（例：12月26日から 1月7日まで） */
export function questPeriod(quest: Pick<Quest, 'start' | 'end'>): string {
  return `${monthDay(quest.start)}から ${monthDay(quest.end)}まで`;
}

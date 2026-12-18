// サーバーとやりとりする 形と、記録の合わせ方（タスク1・設計の4章）。
// ブラウザにも React にも 頼らないので、node --test で そのまま確かめられる。
//
// 合わせ方の決まり
// - ゲーム：（累計の歩数, 何巡り目）が 大きいほうを残す。会った敵は 敵ごとに 大きいほう。画面用の pending は 送らない
// - 日ごとの歩数：端末の値と サーバーの合計の 大きいほう（2台で歩いても 減らない）
// - 目標歩数：本人も 管理者も 変えるので、目標だけの 変更日時で あとのほうを残す（プロフィールの ほかの項目とは 別）

import { fnv1a } from './random.ts';
import { normalizeGame } from './game.ts';
import type { AppUser, CompleteBirthday, EnemyId, GameState, Gender, ShareState, ShareTarget, TextSize } from './types.ts';

// ---------- サーバーに送る形 ----------

export interface WireGame {
  seed: number;
  totalSteps: number;
  lap: number;
  pos: number;
  level: number;
  exp: number;
  points: number;
  seen: Partial<Record<EnemyId, number>>;
}

/** プロフィールの変更（目標歩数は ふくめない。目標は 目標だけで 送る：outbox の type: 'goal'） */
export interface WireProfilePatch {
  name: string;
  nickname: string;
  heightCm: number;
  weightKg: number;
  textSize: TextSize;
}

export interface RegisterPayload {
  profile: {
    name: string;
    birthday: string;
    letter: string | null;
    nickname: string;
    gender: Gender;
    heightCm: number;
    weightKg: number;
    dailyGoalSteps: number;
    textSize: TextSize;
    facilityId: string;
    careManagerId: string | null;
  };
  shares: Record<ShareTarget, ShareState>;
  game: WireGame;
  registeredAt: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** 誕生日を サーバーの形（YYYY-MM-DD）にする */
export function birthdayText(b: CompleteBirthday): string {
  return `${b.year}-${pad(b.month)}-${pad(b.day)}`;
}

export function toWireGame(game: GameState): WireGame {
  return {
    seed: game.seed,
    totalSteps: game.totalSteps,
    lap: game.lap,
    pos: game.pos,
    level: game.level,
    exp: game.exp,
    points: game.points,
    seen: { ...game.seen },
  };
}

export function toWireProfilePatch(user: AppUser): WireProfilePatch {
  return {
    name: user.name,
    nickname: user.nickname,
    heightCm: user.heightCm,
    weightKg: user.weightKg,
    textSize: user.textSize,
  };
}

// ---------- 目標歩数（本人と 管理者の どちらが あとで 変えたか） ----------

export interface ServerGoal {
  dailyGoalSteps: number;
  /** サーバーで 目標が 最後に 変わった日時。だれも 変えていなければ null */
  goalChangedAt: string | null;
}

/** hoho_pull_goal の 返事を 読む。形が ちがえば null（取りこまない） */
export function parseServerGoal(raw: unknown): ServerGoal | null {
  if (!isObject(raw)) return null;
  const steps = raw.dailyGoalSteps;
  if (typeof steps !== 'number' || !Number.isInteger(steps) || steps < 100 || steps > 100_000) return null;
  const at = raw.goalChangedAt;
  if (at !== null && (typeof at !== 'string' || Number.isNaN(Date.parse(at)))) return null;
  return { dailyGoalSteps: steps, goalChangedAt: at };
}

/**
 * サーバーの目標を 端末に 取りこむか。
 * - 端末に まだ送っていない 目標の変更が あれば 取りこまない（送ったあとで サーバーが あとのほうを 決める）
 * - サーバーで だれも 変えていない（null）・値が 同じ なら 取りこまない
 * - 端末で 変えた日時が わからない（前の版の 記録）なら、サーバーのほうを 正とする
 * - それ以外は サーバーで 変わったのが あとのときだけ
 */
export function shouldAdoptServerGoal(
  local: Pick<AppUser, 'dailyGoalSteps' | 'goalChangedAt'>,
  server: ServerGoal,
  pendingLocalGoal: boolean,
): boolean {
  if (pendingLocalGoal || server.goalChangedAt === null || server.dailyGoalSteps === local.dailyGoalSteps) return false;
  const serverAt = Date.parse(server.goalChangedAt);
  const localAt = typeof local.goalChangedAt === 'string' ? Date.parse(local.goalChangedAt) : Number.NaN;
  if (Number.isNaN(localAt)) return true;
  return serverAt > localAt;
}

export function toRegisterPayload(user: AppUser): RegisterPayload {
  return {
    profile: {
      name: user.name,
      birthday: birthdayText(user.birthday),
      letter: user.letter,
      nickname: user.nickname,
      gender: user.gender,
      heightCm: user.heightCm,
      weightKg: user.weightKg,
      dailyGoalSteps: user.dailyGoalSteps,
      textSize: user.textSize,
      facilityId: user.facilityId,
      careManagerId: user.careManagerId,
    },
    shares: user.shares,
    game: toWireGame(user.game),
    registeredAt: user.registeredAt,
  };
}

// ---------- ゲームの合わせ方 ----------

/** 正：a が 先へ進んでいる／負：b が 先へ進んでいる／0：同じ */
export function compareGame(a: Pick<GameState, 'totalSteps' | 'lap'>, b: Pick<GameState, 'totalSteps' | 'lap'>): number {
  if (a.totalSteps !== b.totalSteps) return a.totalSteps - b.totalSteps;
  return a.lap - b.lap;
}

/** 進んでいるほうを 残し、会った敵は 敵ごとに 大きいほうにする。pending は 端末の（local）ものだけ 残す */
export function mergeGame(local: GameState, remote: GameState): GameState {
  const localWins = compareGame(local, remote) >= 0;
  const winner = localWins ? local : remote;
  const seen: GameState['seen'] = {};
  for (const source of [local.seen, remote.seen]) {
    for (const [id, times] of Object.entries(source) as [EnemyId, number][]) {
      seen[id] = Math.max(seen[id] ?? 0, times);
    }
  }
  return { ...winner, seen, pending: localWins ? local.pending : null };
}

// ---------- サーバーから 取りこむ形 ----------

export interface PulledDay {
  date: string;
  /** この端末で 記録した分 */
  mine: number;
  /** すべての端末の 合計 */
  total: number;
}

export interface PulledUser {
  userId: string;
  registeredAt: string;
  profile: {
    name: string;
    birthday: string;
    letter: string | null;
    nickname: string;
    gender: Gender;
    heightCm: number;
    weightKg: number;
    dailyGoalSteps: number;
    textSize: TextSize;
  };
  facilityId: string | null;
  careManagerId: string | null;
  shares: Partial<Record<ShareTarget, ShareState>>;
  game: unknown;
  days: PulledDay[];
  lastReceivedAt: string | null;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** サーバーの返事を 確かめて 取りこめる形にする。形がちがえば null（こわれた値は 使わない） */
export function parsePulled(raw: unknown): PulledUser | null {
  if (!isObject(raw) || !isObject(raw.profile)) return null;
  const p = raw.profile;
  const userId = str(raw.userId);
  const name = str(p.name);
  const nickname = str(p.nickname);
  const birthday = str(p.birthday);
  const heightCm = num(p.heightCm);
  const weightKg = num(p.weightKg);
  const dailyGoalSteps = num(p.dailyGoalSteps);
  if (!userId || !name || !nickname || !birthday || heightCm === null || weightKg === null || dailyGoalSteps === null) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthday)) return null;
  const gender: Gender = p.gender === 'male' || p.gender === 'unanswered' ? p.gender : 'female';
  const textSize: TextSize = p.textSize === 'large' || p.textSize === 'xlarge' ? p.textSize : 'normal';

  const shares: PulledUser['shares'] = {};
  if (isObject(raw.shares)) {
    for (const target of ['facility', 'careManager'] as const) {
      const s = raw.shares[target];
      if (isObject(s) && typeof s.agreed === 'boolean') shares[target] = { agreed: s.agreed, changedAt: str(s.changedAt) ?? new Date(0).toISOString() };
    }
  }

  const days: PulledDay[] = [];
  if (Array.isArray(raw.days)) {
    for (const d of raw.days) {
      if (!isObject(d)) continue;
      const date = str(d.date);
      const mine = num(d.mine);
      const total = num(d.total);
      if (date && /^\d{4}-\d{2}-\d{2}$/.test(date) && mine !== null && total !== null) days.push({ date, mine: Math.max(0, mine), total: Math.max(0, total) });
    }
  }

  return {
    userId,
    registeredAt: str(raw.registeredAt) ?? new Date().toISOString(),
    profile: { name, birthday, letter: str(p.letter), nickname, gender, heightCm, weightKg, dailyGoalSteps, textSize },
    facilityId: str(raw.facilityId),
    careManagerId: str(raw.careManagerId),
    shares,
    game: raw.game ?? null,
    days,
    lastReceivedAt: str(raw.lastReceivedAt),
  };
}

/** 日ごとの歩数：端末の値と サーバーの合計の 大きいほう */
export function mergeDays(local: Record<string, number>, pulled: PulledDay[]): Record<string, number> {
  const merged = { ...local };
  for (const d of pulled) merged[d.date] = Math.max(merged[d.date] ?? 0, d.total);
  return merged;
}

/** この端末で 記録した分（端末ごとの 合計を 送りなおすときの もと） */
export function mineOf(pulled: PulledDay[]): Record<string, number> {
  const mine: Record<string, number> = {};
  for (const d of pulled) if (d.mine > 0) mine[d.date] = d.mine;
  return mine;
}

export interface PulledDefaults {
  facilityId: string;
  careManagerId: string | null;
}

/**
 * 取りこんだ人を 端末の利用者にする。
 * この端末に 同じ人が いれば、歩数とゲームだけ 合わせる（プロフィールなどは 端末のものを 残す）
 */
export function userFromPulled(p: PulledUser, local: AppUser | null, defaults: PulledDefaults): AppUser {
  // サーバーの記録には 形の番号（v）が ない。v:3 を つけて 通さないと「古い記録」として 読まれ、歩数や会った敵が 消える
  const remoteGame = normalizeGame(isObject(p.game) ? { ...p.game, v: 3 } : null, fnv1a(p.userId));
  if (local) {
    return {
      ...local,
      days: mergeDays(local.days, p.days),
      game: mergeGame(local.game, remoteGame),
      lastSyncAt: p.lastReceivedAt ?? local.lastSyncAt,
    };
  }
  const [year, month, day] = p.profile.birthday.split('-').map(Number);
  const iso = p.registeredAt;
  return {
    name: p.profile.name,
    birthday: { year, month, day },
    letter: p.profile.letter,
    nickname: p.profile.nickname,
    gender: p.profile.gender,
    heightCm: p.profile.heightCm,
    weightKg: p.profile.weightKg,
    dailyGoalSteps: p.profile.dailyGoalSteps,
    id: p.userId,
    kana: null,
    careLevel: null,
    facilityId: p.facilityId ?? defaults.facilityId,
    careManagerId: p.careManagerId ?? defaults.careManagerId,
    shares: {
      facility: p.shares.facility ?? { agreed: false, changedAt: iso },
      careManager: p.shares.careManager ?? { agreed: false, changedAt: iso },
    },
    textSize: p.profile.textSize,
    days: mergeDays({}, p.days),
    lastSyncAt: p.lastReceivedAt,
    game: remoteGame,
    registeredAt: iso,
    sample: false,
  };
}

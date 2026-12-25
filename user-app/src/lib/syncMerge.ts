// サーバーとやりとりする 形と、記録の合わせ方（タスク1・設計の4章）。
// ブラウザにも React にも 頼らないので、node --test で そのまま確かめられる。
//
// 合わせ方の決まり（何度 取りこんでも 同じ結果に なり、歩数は へらない・二重に ならない）
// - 日ごとの歩数：ほかの端末の分（サーバーの 合計 − サーバーに ある この端末の分）＋ この端末で 歩いた分
// - ゲーム：先へ 進んでいるほうを残し、すべての端末で 歩いた 合計に 足りない分だけ 進める。会った敵は 敵ごとに 大きいほう
// - 目標歩数・プロフィール：それぞれの 変更日時で あとのほうを残す。まだ 送っていない 変更は 端末のものを 守る
// - 記録を見せる相手：迷ったら「見せない」ほう
// - 施設・担当の ケアマネージャー：サーバーのもの

import { fnv1a } from './random.ts';
import { bossAt, normalizeGame, walk } from './game.ts';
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
  return isLater(server.goalChangedAt, local.goalChangedAt);
}

/** a が b より あとの 日時か。日時が ない・読めない ものは いちばん 前と みる（サーバーと 端末で 書き方が ちがうので 文字では くらべない） */
export function isLater(a: string | null | undefined, b: string | null | undefined): boolean {
  const time = (v: string | null | undefined) => (typeof v === 'string' ? Date.parse(v) || 0 : 0);
  return time(a) > time(b);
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

/**
 * 正：a が 先へ進んでいる／負：b が 先へ進んでいる／0：同じ。
 * 次の巡りを はじめたことを もどさないように、巡りを 先に くらべる（ほかの端末が 前の巡りを 先まで 歩いていても、新しい 巡りのほう）
 */
export function compareGame(a: Pick<GameState, 'totalSteps' | 'lap' | 'pos'>, b: Pick<GameState, 'totalSteps' | 'lap' | 'pos'>): number {
  return a.lap - b.lap || a.totalSteps - b.totalSteps || a.pos - b.pos;
}

/** まだ 見せていない 成果は 端末のものを 残し、いまの レベルと ボスに そろえる */
const keepPending = (game: GameState, pending: GameState['pending']): GameState => ({
  ...game,
  pending: pending && { ...pending, toLevel: game.level, boss: bossAt(game.pos) },
});

/** 進んでいるほうを 残し、会った敵は 敵ごとに 大きいほうにする。pending は 端末の（local）ものを 残す */
export function mergeGame(local: GameState, remote: GameState): GameState {
  const winner = compareGame(local, remote) >= 0 ? local : remote;
  const seen: GameState['seen'] = {};
  for (const source of [local.seen, remote.seen]) {
    for (const [id, times] of Object.entries(source) as [EnemyId, number][]) {
      seen[id] = Math.max(seen[id] ?? 0, times);
    }
  }
  return keepPending({ ...winner, seen }, local.pending);
}

/** ほかの端末で 歩いた分に 追いつく。成果の画面には 出さない（いきなり 知らない 成果が 出て おどろかないように） */
export function catchUpGame(game: GameState, totalSteps: number): GameState {
  if (!(totalSteps > game.totalSteps)) return game;
  return keepPending(walk({ ...game, pending: null }, totalSteps - game.totalSteps), game.pending);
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
  /** プロフィールを 最後に 変えた日時。前の版の サーバーは 返さない（null） */
  profileChangedAt: string | null;
  /** 目標を 最後に 変えた日時。null：登録してから だれも 変えていない／undefined：前の版の サーバーで わからない */
  goalChangedAt?: string | null;
  facilityId: string | null;
  careManagerId: string | null;
  /** 見せる相手の 名前。undefined：前の版の サーバーで わからない／null：決まっていない */
  facilityName?: string | null;
  careManagerName?: string | null;
  shares: Partial<Record<ShareTarget, ShareState>>;
  game: unknown;
  days: PulledDay[];
  /** すべての端末・すべての日の 合計（days は 400日分だけ）。前の版の サーバーは 返さない（null） */
  stepsTotal: number | null;
  /** その日の 目標歩数（日付 → 歩数） */
  dayGoals: Record<string, number>;
  lastReceivedAt: string | null;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

const isDate = (v: string | null): v is string => v !== null && /^\d{4}-\d{2}-\d{2}$/.test(v);

/**
 * サーバーの返事を 確かめて 取りこめる形にする。形がちがえば null（こわれた値は 使わない）。
 * stepsTotal は 返事の user の 外側に 入ってくる
 */
export function parsePulled(raw: unknown, stepsTotal?: unknown): PulledUser | null {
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
      if (isDate(date) && mine !== null && total !== null) days.push({ date, mine: Math.max(0, mine), total: Math.max(0, total) });
    }
  }

  const dayGoals: PulledUser['dayGoals'] = {};
  if (isObject(raw.dayGoals)) {
    for (const [date, steps] of Object.entries(raw.dayGoals)) if (isDate(date) && num(steps)) dayGoals[date] = steps as number;
  }

  return {
    userId,
    registeredAt: str(raw.registeredAt) ?? new Date().toISOString(),
    profile: { name, birthday, letter: str(p.letter), nickname, gender, heightCm, weightKg, dailyGoalSteps, textSize },
    profileChangedAt: str(raw.profileChangedAt),
    ...('goalChangedAt' in raw && { goalChangedAt: str(raw.goalChangedAt) }),
    facilityId: str(raw.facilityId),
    careManagerId: str(raw.careManagerId),
    ...('facilityName' in raw && { facilityName: str(raw.facilityName) }),
    ...('careManagerName' in raw && { careManagerName: str(raw.careManagerName) }),
    shares,
    game: raw.game ?? null,
    days,
    stepsTotal: num(stepsTotal),
    dayGoals,
    lastReceivedAt: str(raw.lastReceivedAt),
  };
}

/** 日ごとの歩数：ほかの端末の分 ＋ この端末で 歩いた分（own。サーバーに まだ 届いていない分も 入る）。いま 出している 数より へらさない */
export function mergeDays(local: Record<string, number>, pulled: PulledDay[], own: Record<string, number> = {}): Record<string, number> {
  const merged = { ...local };
  for (const d of pulled) merged[d.date] = Math.max(merged[d.date] ?? 0, d.total - d.mine + Math.max(d.mine, own[d.date] ?? 0));
  return merged;
}

/** すべての端末で 歩いた 合計：サーバーの 合計 ＋ この端末で 歩いて まだ 届いていない分（since より 前の日は もう 届いている） */
export function stepsOfAllDevices(p: PulledUser, own: Record<string, number>, since: string): number {
  const sent = mineOf(p.days);
  const waiting = Object.entries(own).reduce((sum, [date, n]) => (date >= since ? sum + Math.max(0, n - (sent[date] ?? 0)) : sum), 0);
  return (p.stepsTotal ?? p.days.reduce((sum, d) => sum + d.total, 0)) + waiting;
}

/** この端末で 記録した分（端末ごとの 合計を 送りなおすときの もと） */
export function mineOf(pulled: PulledDay[]): Record<string, number> {
  const mine: Record<string, number> = {};
  for (const d of pulled) if (d.mine > 0) mine[d.date] = d.mine;
  return mine;
}

/**
 * この端末の 台帳が なくなっていた とき（保存が こわれた など）に、つくりなおす：端末の 表示（days）の うち サーバーに ない分は、
 * この端末で 歩いて まだ 送っていない 分。since より 前の日は もう 届いている
 */
export function lostDays(days: Record<string, number>, pulled: PulledDay[], since: string): Record<string, number> {
  const own: Record<string, number> = {};
  for (const [date, n] of Object.entries(days)) {
    const server = pulled.find((d) => d.date === date);
    const missing = n - (server?.total ?? 0);
    if (missing > 0 && date >= since) own[date] = (server?.mine ?? 0) + missing;
  }
  return own;
}

export interface PulledDefaults {
  facilityId: string;
  careManagerId: string | null;
}

/** 端末と サーバーの どちらを 残すかを 決める 項目 */
export type MergeItem = 'profile' | 'goal' | ShareTarget;

/** 取りこむときの、この端末の ようす */
export interface LocalSide {
  /** この端末で 歩いた分の 台帳（日付 → 歩数）。端末の記録に ownDays が まだ ないとき（前の版の 記録）に 使う */
  mine: Record<string, number>;
  /** まだ 送っていない 変更が ある項目 */
  unsent: ReadonlySet<MergeItem>;
  /** サーバーに 聞いたときの 記録。待っている間に 変わった項目は、返事のほうが 古いので 取りこまない */
  asked: AppUser | null;
  /** この日より 前の分は もう 届いている（サーバーが 日ごとに 返す 期間の はじめ） */
  since: string;
}

const changedAtOf = (u: AppUser, item: MergeItem): string | null | undefined =>
  item === 'profile' ? u.profileChangedAt : item === 'goal' ? u.goalChangedAt : u.shares[item].changedAt;

/** 記録を見せる相手：サーバーに 聞くまで わからないので、同じなら サーバーの 日時を もらう。見せるほうへは、サーバーのほうが あとの ときだけ */
function mergeShare(local: ShareState, server: ShareState | undefined): ShareState {
  if (!server || (server.agreed && !local.agreed && !isLater(server.changedAt, local.changedAt))) return local;
  return server;
}

const PROFILE_ITEMS = ['name', 'nickname', 'heightCm', 'weightKg', 'textSize'] as const;

/** この端末に いる人に、サーバーの記録を 合わせる */
function mergeLocal(p: PulledUser, local: AppUser, remoteGame: GameState, side: LocalSide): AppUser {
  const mine = (item: MergeItem) => side.unsent.has(item) || (side.asked !== null && changedAtOf(side.asked, item) !== changedAtOf(local, item));
  const own = { ...(local.ownDays ?? side.mine) };
  const allSteps = stepsOfAllDevices(p, own, side.since);
  const days = mergeDays(local.days, p.days, own);
  for (const [date, n] of Object.entries(mineOf(p.days))) own[date] = Math.max(own[date] ?? 0, n);

  const next: AppUser = {
    ...local,
    days,
    ownDays: own,
    game: catchUpGame(mergeGame(local.game, remoteGame), Math.max(allSteps, local.game.totalSteps, remoteGame.totalSteps)),
    lastSyncAt: p.lastReceivedAt ?? local.lastSyncAt,
    facilityId: p.facilityId ?? local.facilityId,
    // 名前を 返さない 前の版の サーバーでは、担当が いないのか わからないので 端末のものを 残す
    careManagerId: p.careManagerName === undefined ? (p.careManagerId ?? local.careManagerId) : p.careManagerId,
    ...(p.facilityName !== undefined && { facilityName: p.facilityName }),
    ...(p.careManagerName !== undefined && { careManagerName: p.careManagerName }),
    shares: {
      facility: mine('facility') ? local.shares.facility : mergeShare(local.shares.facility, p.shares.facility),
      careManager: mine('careManager') ? local.shares.careManager : mergeShare(local.shares.careManager, p.shares.careManager),
    },
  };
  // 値が 同じなら 日時だけ サーバーのものに する（端末の時計が 進んでいても、あとからの 変更が 負けないように）
  if (p.profileChangedAt !== null && !mine('profile')) {
    const same = PROFILE_ITEMS.every((k) => p.profile[k] === local[k]);
    if (same || isLater(p.profileChangedAt, local.profileChangedAt)) {
      for (const k of PROFILE_ITEMS) Object.assign(next, { [k]: p.profile[k] });
      next.profileChangedAt = p.profileChangedAt;
    }
  }
  if (p.goalChangedAt !== undefined && !mine('goal')) {
    const server = { dailyGoalSteps: p.profile.dailyGoalSteps, goalChangedAt: p.goalChangedAt };
    const same = server.goalChangedAt !== null && server.dailyGoalSteps === local.dailyGoalSteps;
    // 端末の 日時が null：サーバーから もらった 目標か、サーバーが 受けとらなかった 変更（store.ts の settleChange）
    if (same || local.goalChangedAt === null || shouldAdoptServerGoal(local, server, false)) Object.assign(next, server);
  }
  if (Object.keys(p.dayGoals).length > 0) {
    // 今日の 目標は、いま 残したほうに そろえる
    const today = Object.keys(p.dayGoals).sort().at(-1)!;
    next.dayGoals = { ...local.dayGoals, ...p.dayGoals, ...(next.dailyGoalSteps !== p.profile.dailyGoalSteps && { [today]: next.dailyGoalSteps }) };
  }
  return next;
}

/** 取りこんだ人を 端末の利用者にする。この端末に 同じ人が いれば 合わせる（決まりは この ファイルの はじめ） */
export function userFromPulled(p: PulledUser, local: AppUser | null, defaults: PulledDefaults, side: LocalSide): AppUser {
  // サーバーの記録には 形の番号（v）が ない。v:3 を つけて 通さないと「古い記録」として 読まれ、歩数や会った敵が 消える
  const remoteGame = normalizeGame(isObject(p.game) ? { ...p.game, v: 3 } : null, fnv1a(p.userId));
  if (local) return mergeLocal(p, local, remoteGame, side);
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
    careManagerId: p.careManagerName === undefined ? (p.careManagerId ?? defaults.careManagerId) : p.careManagerId,
    ...(p.facilityName !== undefined && { facilityName: p.facilityName }),
    ...(p.careManagerName !== undefined && { careManagerName: p.careManagerName }),
    shares: {
      facility: p.shares.facility ?? { agreed: false, changedAt: iso },
      careManager: p.shares.careManager ?? { agreed: false, changedAt: iso },
    },
    textSize: p.profile.textSize,
    days: mergeDays({}, p.days),
    ownDays: mineOf(p.days),
    lastSyncAt: p.lastReceivedAt,
    goalChangedAt: p.goalChangedAt ?? null,
    profileChangedAt: p.profileChangedAt,
    ...(Object.keys(p.dayGoals).length > 0 && { dayGoals: p.dayGoals }),
    game: catchUpGame(remoteGame, stepsOfAllDevices(p, {}, side.since)),
    registeredAt: iso,
    sample: false,
  };
}

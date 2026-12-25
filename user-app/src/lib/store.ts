// 試作の「サーバー」。利用者情報・日ごとの記録・ゲームの記録・共有の記録を 1か所に置き、
// 利用者アプリと管理者画面が 同じデータを使う（3章「同じデータを使う」）。
// 試作ではブラウザの中に保存する。本実装では この関数をサーバーのAPIに置きかえる。

import { useSyncExternalStore } from 'react';
import { clearServerAdminSession } from './adminServer.ts';
import { dayKey, now as currentTime } from './dates.ts';
import { dropsBetween } from './drops.ts';
import { pullGacha } from './gacha.ts';
import { clearPending, isGameRecord, newGame, normalizeGame, startLap, walk } from './game.ts';
import { normalizeDayGoals, pressStamp, withGoal } from './goalDays.ts';
import { newUuid } from './ids.ts';
import { sameLetter } from './loginMatch.ts';
import { addGains, normalizePlay, playOf, type PlayState } from './play.ts';
import { fnv1a } from './random.ts';
import { normalizeName } from './names.ts';
import { buildSampleUsers, gameSeed, SAMPLE_CARE_MANAGER_ID, SAMPLE_FACILITY_ID, sampleHistory } from './sampleData.ts';
import { SAMPLES_ENABLED, withoutSamples } from './samplePolicy.ts';
import { serverConfig } from './serverConfig.ts';
import { clearSocialLocal } from './socialSeen.ts';
import { readJson, removeKey, writeJson } from './storage.ts';
import { userFromPulled, type PulledUser } from './syncMerge.ts';
import { clearSyncData, isTracked, trackGame, trackGoal, trackProfile, trackRegister, trackShare, trackSteps } from './syncQueue.ts';
import type { AppUser, LoginCredentials, Profile, ShareTarget, TextSize } from './types.ts';

const STORE_KEY = 'hoho.v2';
const OLD_USERS_KEY = 'hoho.users';
const OLD_SESSION_KEY = 'hoho.session';

export interface StoreData {
  version: 2;
  users: AppUser[];
  /** この端末でログインしている利用者（M-02：次から入力しなくても使える） */
  sessionUserId: string | null;
  /** この端末でログインしている管理者側のアカウント */
  adminSessionId: string | null;
  /** サンプルの利用者を作った日 */
  sampleDay: string | null;
}

const listeners = new Set<() => void>();
let state: StoreData = load();

function isAppUser(value: unknown): value is AppUser {
  if (typeof value !== 'object' || value === null) return false;
  const u = value as Partial<AppUser>;
  const b = u.birthday;
  return (
    typeof u.id === 'string' &&
    typeof u.name === 'string' &&
    typeof u.nickname === 'string' &&
    typeof b === 'object' &&
    b !== null &&
    typeof b.year === 'number' &&
    typeof b.month === 'number' &&
    typeof b.day === 'number' &&
    (u.gender === 'female' || u.gender === 'male' || u.gender === 'unanswered') &&
    typeof u.heightCm === 'number' &&
    typeof u.weightKg === 'number' &&
    typeof u.dailyGoalSteps === 'number' &&
    typeof u.shares === 'object' &&
    u.shares !== null &&
    typeof u.shares.facility?.agreed === 'boolean' &&
    typeof u.shares.careManager?.agreed === 'boolean' &&
    typeof u.days === 'object' &&
    u.days !== null &&
    // game は オブジェクトであれば通す。中身（level が数でない など）は 読みこみのあと normalizeGame で直す
    isGameRecord(u.game)
  );
}

/** 前の試作（v1）で登録した人を 新しい形にうつす */
function migrateV1(): AppUser[] {
  const old = readJson<unknown>(OLD_USERS_KEY, []);
  if (!Array.isArray(old)) return [];
  return old.flatMap((o) => {
    if (typeof o !== 'object' || o === null) return [];
    const u = o as Record<string, unknown>;
    const b = u.birthday as AppUser['birthday'] | undefined;
    if (typeof u.id !== 'string' || typeof u.name !== 'string' || !b || typeof b.year !== 'number') return [];
    const agreed = Boolean((u.shareConsent as { agreed?: boolean } | undefined)?.agreed);
    const at = typeof u.registeredAt === 'string' ? u.registeredAt : new Date().toISOString();
    const profile: Profile = {
      name: u.name,
      birthday: b,
      letter: typeof u.letter === 'string' ? u.letter : null,
      nickname: typeof u.nickname === 'string' ? u.nickname : u.name,
      gender: u.gender === 'male' || u.gender === 'unanswered' ? u.gender : 'female',
      heightCm: typeof u.heightCm === 'number' ? u.heightCm : 155,
      weightKg: typeof u.weightKg === 'number' ? u.weightKg : 52,
      dailyGoalSteps: typeof u.dailyGoalSteps === 'number' ? u.dailyGoalSteps : 5000,
    };
    return [newAppUser(profile, agreed, new Date(at), u.id)];
  });
}

function load(): StoreData {
  const saved = readJson<unknown>(STORE_KEY, null);
  if (typeof saved === 'object' && saved !== null && (saved as StoreData).version === 2) {
    const s = saved as StoreData;
    // ゲームと 遊びの記録は 全員 いまの形に直す（古い形・こわれた値も 消さずに直す）
    const users = (Array.isArray(s.users) ? s.users.filter(isAppUser) : []).map((u) => ({
      ...u,
      game: normalizeGame(u.game, gameSeed(u.id)),
      ...(u.play !== undefined && { play: normalizePlay(u.play) }),
      ...(u.dayGoals !== undefined && { dayGoals: normalizeDayGoals(u.dayGoals) }),
    }));
    return {
      version: 2,
      users,
      // いない人のセッションは 残さない（はじめの画面から やりなおせるように）
      sessionUserId: typeof s.sessionUserId === 'string' && users.some((u) => u.id === s.sessionUserId) ? s.sessionUserId : null,
      adminSessionId: typeof s.adminSessionId === 'string' ? s.adminSessionId : null,
      sampleDay: typeof s.sampleDay === 'string' ? s.sampleDay : null,
    };
  }
  const migrated = migrateV1();
  const oldSession = readJson<unknown>(OLD_SESSION_KEY, null);
  return {
    version: 2,
    users: migrated,
    sessionUserId: typeof oldSession === 'string' && migrated.some((u) => u.id === oldSession) ? oldSession : null,
    adminSessionId: null,
    sampleDay: null,
  };
}

function commit(next: StoreData) {
  state = next;
  writeJson(STORE_KEY, next);
  listeners.forEach((l) => l());
}

export function getStore(): StoreData {
  return state;
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 画面から データを読む（変わったら 画面も かわる） */
export function useStore<T>(selector: (s: StoreData) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state));
}

export function findUser(id: string | null | undefined): AppUser | null {
  if (!id) return null;
  return state.users.find((u) => u.id === id) ?? null;
}

/** サンプルの利用者を 今日の日付で用意する（日がかわったら 作りなおす。新しく登録した人は そのまま） */
export function ensureSampleData(at: Date = currentTime()): void {
  // 公開用で サーバーに つながるときは 作らず、前の版が 残した分も 除く（L-02）
  if (!SAMPLES_ENABLED) {
    if (state.users.some((u) => u.sample)) commit(withoutSamples(state));
    return;
  }
  const today = dayKey(at);
  if (state.sampleDay === today && state.users.some((u) => u.sample)) return;
  // この端末でログインしているサンプルの人は 歩いた記録や変更を 消さないよう そのまま残す
  const keep = state.users.find((u) => u.sample && u.id === state.sessionUserId);
  const samples = buildSampleUsers(at).map((u) => (keep && u.id === keep.id ? keep : u));
  const others = state.users.filter((u) => !u.sample);
  commit({ ...state, users: [...samples, ...others], sampleDay: today });
}

function newAppUser(profile: Profile, agreed: boolean, at: Date, id?: string): AppUser {
  const iso = at.toISOString();
  // サーバーでも 同じ ID で 引くので UUID にする（前の試作から うつした人は 前の ID のまま）
  const userId = id ?? newUuid();
  return {
    ...profile,
    name: profile.name.trim(),
    nickname: profile.nickname.trim(),
    id: userId,
    kana: null,
    careLevel: null,
    facilityId: SAMPLE_FACILITY_ID,
    // 記録を見せる相手は U-08 で案内した 施設と 担当のケアマネージャー
    careManagerId: SAMPLE_CARE_MANAGER_ID,
    shares: { facility: { agreed, changedAt: iso }, careManager: { agreed, changedAt: iso } },
    textSize: 'normal',
    days: {},
    lastSyncAt: iso,
    // 登録で 決めた目標の 日時（管理者が あとで 変えたら、サーバーから 取りこむ）
    goalChangedAt: iso,
    dayGoals: { [dayKey(at)]: profile.dailyGoalSteps },
    // 出会う敵を決める種は 人ごとに ちがう（id から作る）
    game: newGame(fnv1a(userId)),
    registeredAt: iso,
    sample: false,
  };
}

function updateUser(id: string, fn: (u: AppUser) => AppUser): AppUser | null {
  let updated: AppUser | null = null;
  const users = state.users.map((u) => {
    if (u.id !== id) return u;
    updated = fn(u);
    return updated;
  });
  if (updated) commit({ ...state, users });
  return updated;
}

/** サーバーに つながる設定のときだけ、サーバーに送る変更を ためる（つながらない設定では 今までどおり ブラウザの中だけ） */
function whenConnected(fn: () => void): void {
  if (serverConfig.status === 'on') fn();
}

// ---------- 利用者アプリ ----------

export function registerAppUser(profile: Profile, agreed: boolean, at: Date = currentTime()): AppUser {
  const user = newAppUser(profile, agreed, at);
  commit({ ...state, users: [...state.users, user], sessionUserId: user.id });
  whenConnected(() => trackRegister(user));
  return user;
}

/** サーバーに ある人を この端末に 取りこんで ログインする（別の端末で 登録した人が 入るとき）。同じ人が この端末に いれば 歩数とゲームを 合わせる */
export function adoptServerUser(pulled: PulledUser, at: Date = currentTime()): AppUser {
  const local = findUser(pulled.userId);
  // 別の端末で 歩いた分を 合わせて 今日の 目標に 届いていれば、ここで スタンプを 押す（S-15）
  const user = pressStamp(userFromPulled(pulled, local, { facilityId: SAMPLE_FACILITY_ID, careManagerId: SAMPLE_CARE_MANAGER_ID }), at);
  const users = local ? state.users.map((u) => (u.id === user.id ? user : u)) : [...state.users, user];
  commit({ ...state, users, sessionUserId: user.id });
  return user;
}

/** サーバーが 記録を 受け取った日時を 入れる（N-19「最後に記録を受け取った日時」） */
export function markReceived(id: string, receivedAt: string): void {
  const at = Date.parse(receivedAt);
  if (Number.isNaN(at)) return;
  const user = findUser(id);
  if (!user || (user.lastSyncAt !== null && Date.parse(user.lastSyncAt) >= at)) return;
  updateUser(id, (u) => ({ ...u, lastSyncAt: new Date(at).toISOString() }));
}

function sameBirthday(a: LoginCredentials['birthday'], b: LoginCredentials['birthday']) {
  return a.year === b.year && a.month === b.month && a.day === b.day;
}

/**
 * 名前・誕生日（・文字）が すべて合う人がいれば ログインする。
 * どれが合わなかったかは 返さない（なりすまし対策 N-13）。同じ人が登録しなおしたときは 新しい登録で入る。
 */
export function loginAppUser(credentials: LoginCredentials, options: { includeSamples?: boolean } = {}): AppUser | null {
  const name = normalizeName(credentials.name);
  const includeSamples = options.includeSamples ?? true;
  const user = [...state.users]
    .reverse()
    .find(
      (u) =>
        (includeSamples || !u.sample) &&
        normalizeName(u.name) === name &&
        sameBirthday(u.birthday, credentials.birthday) &&
        // 文字を 決めた人は 同じ文字のときだけ（C-01）
        sameLetter(u.letter, credentials.letter),
    );
  if (!user) return null;
  commit({ ...state, sessionUserId: user.id });
  return user;
}

export function logoutAppUser(): void {
  commit({ ...state, sessionUserId: null });
}

/**
 * この端末から 1人分の 利用者の記録を 消す（ログアウトのとき C-03）。サンプルの人は 消さない。
 * サーバーに 記録が そろっているかは 呼ぶ側（sync.ts）で 確かめる
 */
export function removeAppUser(id: string): void {
  const target = findUser(id);
  if (!target || target.sample) return;
  commit({ ...state, users: state.users.filter((u) => u.id !== id), sessionUserId: state.sessionUserId === id ? null : state.sessionUserId });
}

export function loginAs(id: string): void {
  if (findUser(id)) commit({ ...state, sessionUserId: id });
}

/** 歩いた分を 1人の 記録に 入れる。日ごとの歩数・その日の目標・冒険・落としもの・スタンプが すすむ */
function walkUser(u: AppUser, steps: number, at: Date): AppUser {
  const key = dayKey(at);
  const game = walk(u.game, steps);
  const before = playOf(u);
  const play = addGains(before, dropsBetween(u.game, game, at.toISOString()));
  const next = pressStamp(
    {
      ...u,
      days: { ...u.days, [key]: (u.days[key] ?? 0) + steps },
      // その日の 目標は 1回だけ 残す（あとで 目標を 変えても、過ぎた日の「達成」が 変わらないように：M-09）
      dayGoals: { ...u.dayGoals, [key]: u.dayGoals?.[key] ?? u.dailyGoalSteps },
      game,
      play,
    },
    at,
  );
  // 成果の画面で 見せる分（別の端末で もう 手に入れていた ものは 数えない）
  const drops = play.gains.slice(before.gains.length).map((g) => g.id);
  const stamped = next.play !== play;
  if (!game.pending || (drops.length === 0 && !stamped)) return next;
  const pending = {
    ...game.pending,
    ...(drops.length > 0 && { drops: [...(game.pending.drops ?? []), ...drops] }),
    ...(stamped && { stamps: (game.pending.stamps ?? 0) + 1 }),
  };
  return { ...next, game: { ...game, pending } };
}

/** 歩数を記録する（M-03）。日ごとの記録・最終受信・冒険が すすむ */
export function recordSteps(id: string, steps: number, at: Date = currentTime()): AppUser | null {
  if (steps <= 0) return findUser(id);
  const key = dayKey(at);
  // サーバーに 送っている人は「最後に受け取った日時」を サーバーが 受け取ったときに かえる（markReceived）
  const sent = isTracked(id);
  const updated = updateUser(id, (u) => ({ ...walkUser(u, steps, at), lastSyncAt: sent ? u.lastSyncAt : at.toISOString() }));
  if (updated) {
    whenConnected(() => {
      trackSteps(id, key, steps, at);
      trackGame(updated, at);
    });
  }
  return updated;
}

/** 冒険の成果を見おわった */
export function finishAdventure(id: string): void {
  updateUser(id, (u) => ({ ...u, game: clearPending(u.game) }));
}

/** 次の巡りを はじめる（はつひのでを こえた人だけ。レベル・ポイント・会った回数は そのまま） */
export function startNextLap(id: string): void {
  const updated = updateUser(id, (u) => ({ ...u, game: startLap(u.game) }));
  if (updated) whenConnected(() => trackGame(updated));
}

/** サブMVPの 遊びの記録を 変える（ガチャ・着がえ・スタンプ など）。変える中身は lib/play.ts の 計算で 作る */
export function updatePlay(id: string, fn: (play: PlayState, user: AppUser) => PlayState): AppUser | null {
  return updateUser(id, (u) => ({ ...u, play: fn(playOf(u), u) }));
}

/**
 * ガチャを 1回 引く（S-07）。引いた その場で 保存するので、すぐ 画面を 閉じても のこる。
 * pullId は「この 1回」の しるしで、同じ しるしでは 2回 引かない。結果は gachaResult(play, pullId) で 読む
 */
export function drawGacha(id: string, pullId: string, at: Date = currentTime(), rand: () => number = Math.random): AppUser | null {
  return updatePlay(id, (play, u) => pullGacha(play, u.game.points, { pullId, at: at.toISOString() }, rand));
}

export function setTextSize(id: string, textSize: TextSize): void {
  const updated = updateUser(id, (u) => ({ ...u, textSize }));
  if (updated) whenConnected(() => trackProfile(updated));
}

/** 記録を見せる相手ごとに 見せる／やめる（M-14・N-14：いつでもやめられる） */
export function setShare(id: string, target: ShareTarget, agreed: boolean, at: Date = currentTime()): void {
  const changedAt = at.toISOString();
  const updated = updateUser(id, (u) => ({ ...u, shares: { ...u.shares, [target]: { agreed, changedAt } } }));
  if (updated) whenConnected(() => trackShare(id, target, agreed, changedAt));
}

/**
 * 1日の目標歩数（M-19）。本人も 管理者側も 変えられる。
 * 目標は プロフィールとは 別に 送る（管理者が サーバーで 変えた目標を、本人の ほかの変更で 上書きしないように）
 */
export function setGoal(id: string, steps: number, at: Date = currentTime()): void {
  const changedAt = at.toISOString();
  const updated = updateUser(id, (u) => ({ ...withGoal(u, steps, at), goalChangedAt: changedAt }));
  if (updated) whenConnected(() => trackGoal(id, steps, changedAt));
}

/** サーバーで 変わった目標（管理者が 変えた など）を この端末に 取りこむ。サーバーには 送りかえさない */
export function adoptServerGoal(id: string, steps: number, changedAt: string, at: Date = currentTime()): void {
  updateUser(id, (u) => ({ ...withGoal(u, steps, at), goalChangedAt: changedAt }));
}

export function updateProfile(id: string, patch: Partial<Pick<AppUser, 'name' | 'nickname' | 'heightCm' | 'weightKg'>>): void {
  const updated = updateUser(id, (u) => ({ ...u, ...patch }));
  if (updated) whenConnected(() => trackProfile(updated));
}

// ---------- 管理者画面 ----------

export function setAdminSession(accountId: string | null): void {
  commit({ ...state, adminSessionId: accountId });
}

// ---------- デモ用 ----------

/** 新しく登録した人に 30日分の記録を入れる（グラフを見るため） */
export function fillSampleHistory(id: string, at: Date = currentTime()): void {
  updateUser(id, (u) => ({ ...u, days: { ...sampleHistory(u.dailyGoalSteps, u.id, at), ...u.days } }));
}

/** この端末に保存したデータを すべて消して、サンプルだけに もどす */
const resetHooks = new Set<() => void>();
/** 「はじめの状態に もどす」ときに いっしょに 消す ものを 足す（広告・特典・歩く力の 記録の 見本など） */
export function onReset(hook: () => void): void {
  resetHooks.add(hook);
}

export function resetAll(at: Date = currentTime()): void {
  removeKey(OLD_USERS_KEY);
  removeKey(OLD_SESSION_KEY);
  clearSyncData();
  clearServerAdminSession();
  clearSocialLocal();
  resetHooks.forEach((hook) => hook());
  commit({ version: 2, users: SAMPLES_ENABLED ? buildSampleUsers(at) : [], sessionUserId: null, adminSessionId: null, sampleDay: dayKey(at) });
}

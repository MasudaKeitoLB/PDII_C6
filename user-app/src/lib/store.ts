// 試作の「サーバー」。利用者情報・日ごとの記録・ゲームの記録・共有の記録を 1か所に置き、
// 利用者アプリと管理者画面が 同じデータを使う（3章「同じデータを使う」）。
// 試作ではブラウザの中に保存する。本実装では この関数をサーバーのAPIに置きかえる。

import { useSyncExternalStore } from 'react';
import { dayKey, now as currentTime } from './dates.ts';
import { clearPending, isGameRecord, newGame, normalizeGame, startLap, walk } from './game.ts';
import { newUuid } from './ids.ts';
import { sameLetter } from './loginMatch.ts';
import { mergePlay, playOf, type PlayState } from './play.ts';
import type { DatedChange } from './outbox.ts';
import { fnv1a } from './random.ts';
import { normalizeName } from './names.ts';
import { buildSampleUsers, gameSeed, SAMPLE_CARE_MANAGER_ID, SAMPLE_FACILITY_ID, sampleHistory } from './sampleData.ts';
import { serverConfig } from './serverConfig.ts';
import { readJson, removeKey } from './storage.ts';
import { catchUpGame, isLater, userFromPulled, type LocalSide, type PulledUser } from './syncMerge.ts';
import {
  clearSyncData,
  currentId,
  getSyncData,
  isTracked,
  refreshSyncData,
  trackGame,
  trackGoal,
  trackProfile,
  trackRegister,
  trackShare,
  trackSteps,
} from './syncQueue.ts';
import { tabState } from './tabState.ts';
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

/** 保存してある 中身。ほかのタブと いっしょに 使っても、どちらの 記録も 消えない（決まりは lib/tabState.ts） */
const store = tabState<StoreData>(STORE_KEY, load);
/** いちばん 新しい 中身に 変更を 当てて 保存する */
const commit = store.update;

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
    // 登録した日時が 読めない ときは 今にする（日時に ならない値を そのまま 使うと、読みこみが 止まって アプリが 開かない）
    const registered = Date.parse(String(u.registeredAt));
    const at = Number.isNaN(registered) ? new Date() : new Date(registered);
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
    return [newAppUser(profile, agreed, at, u.id)];
  });
}

function load(saved: unknown): StoreData {
  if (typeof saved === 'object' && saved !== null && (saved as StoreData).version === 2) {
    const s = saved as StoreData;
    // ゲームの記録は 全員 いまの形に直す（古い形・こわれた値も 消さずに直す）
    const users = (Array.isArray(s.users) ? s.users.filter(isAppUser) : []).map((u) => ({ ...u, game: normalizeGame(u.game, gameSeed(u.id)) }));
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

export function getStore(): StoreData {
  return store.get();
}

export function subscribe(listener: () => void): () => void {
  return store.subscribe(listener);
}

/** 画面から データを読む（変わったら 画面も かわる） */
export function useStore<T>(selector: (s: StoreData) => T): T {
  return useSyncExternalStore(subscribe, () => selector(getStore()));
}

export function findUser(id: string | null | undefined): AppUser | null {
  if (!id) return null;
  return getStore().users.find((u) => u.id === id) ?? null;
}

/** サンプルの利用者を 今日の日付で用意する（日がかわったら 作りなおす。新しく登録した人は そのまま） */
export function ensureSampleData(at: Date = currentTime()): void {
  const today = dayKey(at);
  commit((s) => {
    if (s.sampleDay === today && s.users.some((u) => u.sample)) return s;
    // この端末でログインしているサンプルの人は 歩いた記録や変更を 消さないよう そのまま残す
    const keep = s.users.find((u) => u.sample && u.id === s.sessionUserId);
    const samples = buildSampleUsers(at).map((u) => (keep && u.id === keep.id ? keep : u));
    const others = s.users.filter((u) => !u.sample);
    return { ...s, users: [...samples, ...others], sampleDay: today };
  });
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
    profileChangedAt: iso,
    // 出会う敵を決める種は 人ごとに ちがう（id から作る）
    game: newGame(fnv1a(userId)),
    registeredAt: iso,
    sample: false,
  };
}

/** 1人分を 変える。again：ほかのタブと 書きこみが 重なって、もう一度 当てる とき（lib/tabState.ts） */
function updateUser(id: string, fn: (u: AppUser, again: boolean) => AppUser): AppUser | null {
  commit((s, again) => {
    const before = s.users.find((u) => u.id === id);
    if (!before) return s;
    const after = fn(before, again);
    return after === before ? s : { ...s, users: s.users.map((u) => (u === before ? after : u)) };
  });
  return findUser(id);
}

/** サーバーに つながる設定のときだけ、サーバーに送る変更を ためる（つながらない設定では 今までどおり ブラウザの中だけ） */
function whenConnected(fn: () => void): void {
  if (serverConfig.status === 'on') fn();
}

// ---------- 利用者アプリ ----------

export function registerAppUser(profile: Profile, agreed: boolean, at: Date = currentTime()): AppUser {
  const user = newAppUser(profile, agreed, at);
  commit((s) => ({ ...s, users: [...s.users, user], sessionUserId: user.id }));
  whenConnected(() => trackRegister(user));
  return user;
}

/** サーバーの 記録を 1人分 合わせた 一覧。この端末に いない人は 足す */
function withPulled(users: AppUser[], pulled: PulledUser, side: LocalSide): AppUser[] {
  const local = users.find((u) => u.id === pulled.userId) ?? null;
  const user = userFromPulled(pulled, local, { facilityId: SAMPLE_FACILITY_ID, careManagerId: SAMPLE_CARE_MANAGER_ID }, side);
  return local ? users.map((u) => (u === local ? user : u)) : [...users, user];
}

/**
 * サーバーに ある人を この端末に 取りこんで ログインする（別の端末で 登録した人が 入るとき）。同じ人が この端末に いれば 合わせる。
 * enter が false なら 取りこむだけ（ログアウトの とちゅうで 記録を まとめる とき）
 */
export function adoptServerUser(pulled: PulledUser, side: LocalSide, enter = true): AppUser {
  commit((s) => ({ ...s, users: withPulled(s.users, pulled, side), sessionUserId: enter ? pulled.userId : s.sessionUserId }));
  return findUser(pulled.userId)!;
}

/** この端末に いる人に、サーバーの 新しい記録を 合わせる（ほかの端末で 歩いた分・変えたこと。H-03）。ログインしている人は かえない */
export function mergeServerUser(pulled: PulledUser, side: LocalSide): AppUser | null {
  commit((s) => (s.users.some((u) => u.id === pulled.userId) ? { ...s, users: withPulled(s.users, pulled, side) } : s));
  return findUser(pulled.userId);
}

/** サーバーが 記録を 受け取った日時を 入れる（N-19「最後に記録を受け取った日時」） */
export function markReceived(id: string, receivedAt: string): void {
  const at = Date.parse(receivedAt);
  if (Number.isNaN(at)) return;
  updateUser(id, (u) => (u.lastSyncAt !== null && Date.parse(u.lastSyncAt) >= at ? u : { ...u, lastSyncAt: new Date(at).toISOString() }));
}

function sameBirthday(a: LoginCredentials['birthday'], b: LoginCredentials['birthday']) {
  return a.year === b.year && a.month === b.month && a.day === b.day;
}

/**
 * 名前と 誕生日が 合う人。先に 登録した人から（サーバーの ログインと 同じ 順番。同じ人が 2回 登録していても、いつも 同じ 記録に つながる）。
 * サンプルの人は さいご
 */
function findPeople(credentials: LoginCredentials, includeSamples: boolean): AppUser[] {
  const name = normalizeName(credentials.name);
  const time = (u: AppUser) => Date.parse(u.registeredAt) || 0;
  return store
    .refresh()
    .users.filter((u) => (includeSamples || !u.sample) && normalizeName(u.name) === name && sameBirthday(u.birthday, credentials.birthday))
    .sort((a, b) => Number(a.sample) - Number(b.sample) || time(a) - time(b));
}

/**
 * 名前・誕生日（・文字）が すべて合う人がいれば ログインする。
 * どれが合わなかったかは 返さない（なりすまし対策 N-13）。
 */
export function loginAppUser(credentials: LoginCredentials, options: { includeSamples?: boolean } = {}): AppUser | null {
  // 文字を 決めた人は 同じ文字のときだけ（C-01）
  const user = findPeople(credentials, options.includeSamples ?? true).find((u) => sameLetter(u.letter, credentials.letter));
  if (!user) return null;
  loginAs(user.id);
  return user;
}

/**
 * この端末に、お名前・誕生日・文字が ぜんぶ 同じ人が もう いるか（H-02：もう一度 登録しようとしている）。
 * 文字だけ ちがう人が いても 何も 知らせない（合言葉の文字を ためせる 穴に しない）
 */
export function findSameUsers(credentials: LoginCredentials, options: { includeSamples?: boolean } = {}): AppUser[] {
  return findPeople(credentials, options.includeSamples ?? true).filter((u) => (u.letter ?? null) === credentials.letter);
}

/**
 * 同じ人の 2つの 記録を まとめる（H-02）。サーバーに 送る人の 歩いた分は、先に syncQueue.ts の joinAccount で to の 台帳へ
 * うつしておく。from で 入っていたら to に かわる。成果の画面には 出さない。何度 呼んでも 同じ
 */
export function joinUsers(from: string, to: string): void {
  const own = getSyncData().localDays[to];
  commit((s) => {
    const old = s.users.find((u) => u.id === from);
    const user = s.users.find((u) => u.id === to);
    if (!old || !user || old === user) return s;
    const joined = { ...(own ? followOwnDays(user, own, true) : addWalked(user, old.days)) };
    if (old.play) joined.play = mergePlay(playOf(joined), old.play);
    return { ...s, users: s.users.flatMap((u) => (u === old ? [] : u === user ? [joined] : [u])), sessionUserId: s.sessionUserId === from ? to : s.sessionUserId };
  });
}

export function logoutAppUser(): void {
  commit((s) => ({ ...s, sessionUserId: null }));
}

/**
 * この端末から 1人分の 利用者の記録を 消す（ログアウトのとき C-03）。サンプルの人は 消さない。
 * サーバーに 記録が そろっているかは 呼ぶ側（sync.ts）で 確かめる
 */
export function removeAppUser(id: string): void {
  commit((s) => {
    if (!s.users.some((u) => u.id === id && !u.sample)) return s;
    return { ...s, users: s.users.filter((u) => u.id !== id), sessionUserId: s.sessionUserId === id ? null : s.sessionUserId };
  });
}

export function loginAs(id: string): void {
  commit((s) => (s.users.some((u) => u.id === id) ? { ...s, sessionUserId: id } : s));
}

/** 歩数を記録する（M-03）。日ごとの記録・最終受信・冒険が すすむ */
export function recordSteps(walker: string, steps: number, at: Date = currentTime()): AppUser | null {
  // 同じ人の べつの記録に まとめたあと（H-02。ほかのタブで まとめた ときも）、画面が 前の ID で 呼んでも いまの 記録に 入れる
  refreshSyncData();
  store.refresh();
  if (steps <= 0 || !findUser(currentId(walker))) return findUser(currentId(walker));
  const before = getSyncData().localDays[currentId(walker)];
  const key = dayKey(at);
  // 送る分の 台帳（この端末の 日ごとの 合計）が あれば 先に そちらへ 足し、表示と 冒険を 台帳に 追いつかせる
  const own = serverConfig.status === 'on' ? trackSteps(walker, key, steps, at) : null;
  const id = currentId(walker);
  // サーバーに 送っている人は「最後に受け取った日時」を サーバーが 受け取ったときに かえる（markReceived）
  const sent = isTracked(id);
  const updated = updateUser(id, (u) => {
    if (own === null) return walkSteps(u, key, steps, at.toISOString());
    const next = followOwnDays({ ...u, ownDays: u.ownDays ?? before }, { [key]: own });
    return sent ? next : { ...next, lastSyncAt: at.toISOString() };
  });
  if (updated) whenConnected(() => trackGame(updated, at));
  return updated;
}

/** べつの記録で 歩いた分を 足す（台帳の ない、つながらない設定の人）。成果の画面には 出さない */
function addWalked(u: AppUser, more: Record<string, number>): AppUser {
  const days = { ...u.days };
  let walked = 0;
  for (const [key, n] of Object.entries(more)) {
    days[key] = (days[key] ?? 0) + n;
    walked += n;
  }
  return { ...u, days, game: catchUpGame(u.game, u.game.totalSteps + walked) };
}

/** 歩いた分を 1人の 記録に 入れる */
function walkSteps(u: AppUser, key: string, steps: number, lastSyncAt = u.lastSyncAt): AppUser {
  return { ...u, days: { ...u.days, [key]: (u.days[key] ?? 0) + steps }, lastSyncAt, game: walk(u.game, steps) };
}

/**
 * この端末で 歩いた分の 台帳（own：日付 → 合計）に、表示と 冒険を 追いつかせる。まだ 入れていない分だけ 足すので、
 * ほかのタブと 重なって 2回 当てても 二重に ならず、とちゅうで 止まっても つぎに そろう（H-03）。
 * 台帳が 0 の日は、べつの日へ うつした分（M-05）。もとの日から 引くので、冒険は 進まない。
 * quiet：成果の画面に 出さない
 */
function followOwnDays(u: AppUser, own: Record<string, number>, quiet = false): AppUser {
  const days = { ...u.days };
  const ownDays = { ...u.ownDays };
  let walked = 0;
  let changed = false;
  for (const [key, total] of Object.entries(own)) {
    const had = ownDays[key] ?? 0;
    const more = total === 0 ? -had : Math.max(0, total - had);
    if (more === 0) continue;
    changed = true;
    ownDays[key] = total;
    days[key] = Math.max(0, (days[key] ?? 0) + more);
    walked += more;
  }
  if (!changed) return u;
  const game = quiet ? catchUpGame(u.game, u.game.totalSteps + walked) : walked > 0 ? walk(u.game, walked) : u.game;
  return { ...u, days, ownDays, game };
}

/** 台帳に あるのに まだ 表示と 冒険に 入っていない分を 入れる（ほかのタブと 書きこみが 重なったあと など） */
export function catchUpOwnSteps(id: string): void {
  const own = getSyncData().localDays[id];
  // 前の版の 記録（ownDays が ない）は、台帳の分が もう 入っている
  if (own) updateUser(id, (u) => (u.ownDays ? followOwnDays(u, own) : { ...u, ownDays: own }));
}

/** 台帳を つくりなおした あとに 呼ぶ：表示に もう 入っている分として、台帳と そろえる（二重に 足さない） */
export function alignOwnDays(id: string): void {
  const own = getSyncData().localDays[id];
  if (own) updateUser(id, (u) => ({ ...u, ownDays: own }));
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
  let made: PlayState | null = null;
  return updateUser(id, (u, again) => {
    // もう一度 当てる ときは、画面に 出した 結果（ガチャで 出た もの など）が かわらないように、作りなおさずに 合わせる
    made = again && made ? mergePlay(playOf(u), made) : fn(playOf(u), u);
    return { ...u, play: made };
  });
}

export function setTextSize(id: string, textSize: TextSize, at: Date = currentTime()): void {
  changeProfile(id, { textSize }, at);
}

function changeProfile(id: string, patch: Partial<AppUser>, at: Date): void {
  const profileChangedAt = at.toISOString();
  const updated = updateUser(id, (u, again) => (again && isLater(u.profileChangedAt, profileChangedAt) ? u : { ...u, ...patch, profileChangedAt }));
  if (updated) whenConnected(() => trackProfile(updated, at));
}

/** 記録を見せる相手ごとに 見せる／やめる（M-14・N-14：いつでもやめられる） */
export function setShare(id: string, target: ShareTarget, agreed: boolean, at: Date = currentTime()): void {
  const changedAt = at.toISOString();
  const updated = updateUser(id, (u, again) =>
    again && isLater(u.shares[target].changedAt, changedAt) ? u : { ...u, shares: { ...u.shares, [target]: { agreed, changedAt } } },
  );
  if (updated) whenConnected(() => trackShare(id, target, agreed, changedAt));
}

/**
 * 1日の目標歩数（M-19）。本人も 管理者側も 変えられる。
 * 目標は プロフィールとは 別に 送る（管理者が サーバーで 変えた目標を、本人の ほかの変更で 上書きしないように）
 */
export function setGoal(id: string, steps: number, at: Date = currentTime()): void {
  const changedAt = at.toISOString();
  const updated = updateUser(id, (u, again) => (again && isLater(u.goalChangedAt, changedAt) ? u : { ...u, dailyGoalSteps: steps, goalChangedAt: changedAt }));
  if (updated) whenConnected(() => trackGoal(id, steps, changedAt));
}

/**
 * 送った 変更の 日時を なおす（M-05）。送っている間に また 変えていたら さわらない。
 * - 受けとられた（receivedAt）：端末の時計が 進んでいて サーバーより 先の 日時なら、受けとった日時に する。あとからの 管理者の 変更が 負けないように
 * - 受けとられなかった（null）：変えた日時を なくし、つぎの 取りこみで サーバーの 値に もどす。画面だけ「見せていない」に ならないように
 */
export function settleChange(id: string, change: DatedChange, receivedAt: string | null): void {
  const fix = (at: string | null | undefined): string | null | undefined => {
    if (at !== change.changedAt) return at;
    if (receivedAt === null) return null;
    return isLater(at, receivedAt) ? receivedAt : at;
  };
  updateUser(id, (u) => {
    if (change.type === 'share') {
      const share = u.shares[change.target];
      const changedAt = fix(share.changedAt) ?? new Date(0).toISOString();
      return changedAt === share.changedAt ? u : { ...u, shares: { ...u.shares, [change.target]: { ...share, changedAt } } };
    }
    const key = change.type === 'goal' ? 'goalChangedAt' : 'profileChangedAt';
    const changedAt = fix(u[key]);
    return changedAt === u[key] ? u : { ...u, [key]: changedAt };
  });
}

/** サーバーで 変わった目標（管理者が 変えた など）を この端末に 取りこむ。サーバーには 送りかえさない */
export function adoptServerGoal(id: string, steps: number, changedAt: string): void {
  updateUser(id, (u) => ({ ...u, dailyGoalSteps: steps, goalChangedAt: changedAt }));
}

export function updateProfile(id: string, patch: Partial<Pick<AppUser, 'name' | 'nickname' | 'heightCm' | 'weightKg'>>, at: Date = currentTime()): void {
  changeProfile(id, patch, at);
}

// ---------- 管理者画面 ----------

export function setAdminSession(accountId: string | null): void {
  commit((s) => ({ ...s, adminSessionId: accountId }));
}

// ---------- デモ用 ----------

/** 新しく登録した人に 30日分の記録を入れる（グラフを見るため） */
export function fillSampleHistory(id: string, at: Date = currentTime()): void {
  updateUser(id, (u) => ({ ...u, days: { ...sampleHistory(u.dailyGoalSteps, u.id, at), ...u.days } }));
}

/** この端末に保存したデータを すべて消して、サンプルだけに もどす */
export function resetAll(at: Date = currentTime()): void {
  removeKey(OLD_USERS_KEY);
  removeKey(OLD_SESSION_KEY);
  clearSyncData();
  commit(() => ({ version: 2, users: buildSampleUsers(at), sessionUserId: null, adminSessionId: null, sampleDay: dayKey(at) }));
}

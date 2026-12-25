// サーバーへ 送る・サーバーから ログインで 取りこむ（設計の3章）。
//
// 送るのは 次のときだけ：開いたとき／ネットが もどったとき／画面が もどったとき／60秒ごと／変更が積まれて 10秒後（登録は すぐ）。
// 開いたとき／ネットが もどったとき／画面が もどったとき／60秒ごと には、送ったあとで サーバーの 記録も 取りに行く
// （ほかの端末で 歩いた分・変えたこと。管理者が 変えた目標。H-03・M-19）。歩いている間の「変更が積まれて 10秒後」では 取りに行かない。
// 失敗したら 2秒から 2倍ずつ（最大5分）待って やりなおす。送りきれていない分は ブラウザに 残っているので、閉じても なくならない。
// 同時に 1つしか 走らせない。サーバーの関数は 何度 送っても 同じ結果になるように 作ってある。

import { addDays, clockCorrection, correctClock, dayKey, now } from './dates.ts';
import { callRpc } from './server.ts';
import { serverConfig } from './serverConfig.ts';
import { newToken } from './ids.ts';
import { normalizeName } from './names.ts';
import { nextBase, nextDelay, takeBatch, type OutboxItem } from './outbox.ts';
import {
  adoptServerGoal,
  adoptServerUser,
  alignOwnDays,
  catchUpOwnSteps,
  findSameUsers,
  findUser,
  getStore,
  joinUsers,
  loginAs,
  markReceived,
  mergeServerUser,
  removeAppUser,
  setShare,
  settleChange,
} from './store.ts';
import {
  adoptAccount,
  ackSent,
  clearSyncWarning,
  currentId,
  getAccount,
  getDeviceId,
  getSyncData,
  hasPendingGoal,
  hasPendingProfile,
  hasPendingShare,
  isUuid,
  joinAccount,
  joinWhenFound,
  markRegistered,
  moveDay,
  noteOlder,
  noteServerName,
  noteServerTime,
  onQueued,
  reconcileDays,
  recordSyncSkipped,
  removeAccount,
  setAccountState,
  setLeaving,
  trackGame,
  trackGoal,
  trackProfile,
  trackRegister,
  trackShare,
  type Account,
} from './syncQueue.ts';
import {
  birthdayText,
  compareGame,
  isLater,
  lostDays,
  mineOf,
  parsePulled,
  parseServerGoal,
  shouldAdoptServerGoal,
  type LocalSide,
  type MergeItem,
  type PulledUser,
  type RegisterPayload,
  type WireGame,
} from './syncMerge.ts';
import type { AppUser, LoginCredentials } from './types.ts';

const QUEUE_DELAY_MS = 10_000;
const POLL_MS = 60_000;
const HIDE_BATCH = 50;
const MAX_ROUNDS = 20;

interface RpcStatus {
  status?: string;
  received_at?: string;
  seconds?: number;
  skipped?: number;
  /** 受けとらなかった 変更の 番号（送った 順、0 から）。前の版の サーバーは 返さない */
  skippedIndexes?: unknown;
  user?: unknown;
  stepsTotal?: unknown;
  now?: unknown;
  /** 同じ お名前・誕生日・文字で、先に 登録した 記録が あるか（H-02）。前の版の サーバーは 返さない */
  hasOlder?: unknown;
}

let started = false;
let running = false;
let rerun = false;
let timer: number | null = null;
let dueAt = Infinity;
let backoff: number | null = null;
/** 失敗したあと この時刻までは 送らない（60秒ごと・画面が もどったとき などでは 早めない） */
let blockedUntil = 0;
/** 次に 送るときに、サーバーの 記録も 取りに行くか（開いたときは 取りに行く） */
let pullRequested = true;

function requestPull(): void {
  pullRequested = true;
}

/**
 * 次に送る時刻を決める（もっと早い予定が すでに あるときは そのまま）。
 * force：失敗のあとの 待ち時間を 無視して 送る（ネットが もどったとき・ログインしたとき）
 */
function schedule(delayMs: number, force = false): void {
  let at = Date.now() + delayMs;
  if (!force && blockedUntil > at) at = blockedUntil;
  if (timer !== null) {
    if (dueAt <= at) return;
    window.clearTimeout(timer);
  }
  dueAt = at;
  timer = window.setTimeout(
    () => {
      timer = null;
      dueAt = Infinity;
      void flush();
    },
    Math.max(0, at - Date.now()),
  );
}

function registerArgs(userId: string, token: string, payload: RegisterPayload) {
  return {
    p_user_id: userId,
    p_device_id: getDeviceId(),
    p_token: token,
    p_profile: payload.profile,
    p_shares: payload.shares,
    p_game: payload.game,
    p_registered_at: payload.registeredAt,
  };
}

function received(userId: string, at: unknown): void {
  if (typeof at !== 'string' || Number.isNaN(Date.parse(at))) return;
  markReceived(userId, at);
  noteServerTime(userId, at);
}

const DAY_MS = 86_400_000;

/**
 * 端末の時計が サーバーと 1日より 大きく ずれていたら、アプリの中の「いま」を サーバーに そろえる（M-05）。そのままだと、サーバーが
 * 受けとれない 日付で 歩数を 数えつづける。1日より 小さい ずれは、端末に 出ている 日付の ほうに 合わせておく。
 * 時計を なおした あとに 古い 直しが のこらないよう、保存は しない
 */
function learnClock(serverNow: unknown): void {
  const at = typeof serverNow === 'string' ? Date.parse(serverNow) : NaN;
  if (Number.isNaN(at)) return;
  const gap = at - Date.now();
  correctClock(Math.abs(gap) >= DAY_MS ? gap : 0);
}

/** サーバーが 受けとらなかった 日（利用者と 日付） */
const refusedDays = new Set<string>();

/** サーバーが 受けとらなかった 歩数を、ほんとうに 歩いた日へ うつす。その日も だめなら 今日へ */
function moveRefusedDay(userId: string, date: string, at: string): void {
  refusedDays.add(`${userId}:${date}`);
  const today = dayKey(now());
  // 歩いた 時刻が わかれば そこから、わからなければ（台帳から 送りなおした 日）その日の 昼から、時計の ずれを なおす
  const walkedAt = dayKey(new Date(at)) === date ? at : `${date}T12:00:00`;
  const walkedOn = dayKey(new Date(Date.parse(walkedAt) + clockCorrection()));
  const to = [walkedOn, today].find((d) => d <= today && !refusedDays.has(`${userId}:${d}`));
  if (!to) return;
  moveDay(userId, date, to);
  catchUpOwnSteps(userId);
}

/** 変更を 送れた あとの 後しまつ（送れた分を 消す・受けとられなかった分を なおす） */
function pushed(userId: string, batch: OutboxItem[], reply: RpcStatus): void {
  learnClock(reply.received_at);
  received(userId, reply.received_at);
  const skipped = typeof reply.skipped === 'number' ? reply.skipped : 0;
  const refused = new Set(Array.isArray(reply.skippedIndexes) ? reply.skippedIndexes : skipped >= batch.length ? batch.keys() : []);
  ackSent(batch);
  batch.forEach(({ body }, i) => {
    if (body.type === 'day') {
      if (refused.has(i)) moveRefusedDay(userId, body.date, body.at);
    } else if (body.type !== 'game') {
      settleChange(userId, body, refused.has(i) ? null : (reply.received_at ?? body.changedAt));
      if (body.type === 'profile' && !refused.has(i)) noteServerName(userId, body.profile.name);
    }
  });
  if (skipped > 0) {
    // 同じものを 何度 送っても 通らない。サーバーの 記録を 取りに行って、画面を そろえる
    console.warn(`サーバーが ${skipped}件を 受けとりませんでした`);
    recordSyncSkipped(userId, skipped);
  }
}

/** 1人分を 送る。通信の失敗なら false（あとで やりなおす） */
async function flushAccount(userId: string): Promise<boolean> {
  // 台帳の 歩数が 表示に まだ 入っていなければ、送る前に そろえる
  catchUpOwnSteps(userId);
  const account = getAccount(userId);
  if (!account || account.state !== 'active') return true;

  if (!account.registered) {
    if (!account.register) {
      setAccountState(userId, 'rejected');
      return true;
    }
    const res = await callRpc<RpcStatus>('hoho_register_user', registerArgs(userId, account.token, account.register));
    if (!res.ok) return false;
    if (res.data.status !== 'ok') {
      // 利用者ID の重なり・値の不正：このまま 送りつづけても 通らないので、この端末の中だけで 使う
      setAccountState(userId, 'rejected');
      return true;
    }
    markRegistered(userId);
    received(userId, res.data.received_at);
  }

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const batch = takeBatch(getSyncData().outbox, userId);
    if (batch.length === 0) return true;
    const res = await callRpc<RpcStatus>('hoho_push_changes', { p_token: account.token, p_changes: batch.map((item) => item.body) });
    if (!res.ok) return false;
    if (res.data.status === 'ok') {
      pushed(userId, batch, res.data);
      continue;
    }
    if (res.data.status === 'invalid_token') {
      // サーバーが この端末の合言葉を 知らない：入りなおすと また送れる。記録は この端末に 残す
      setAccountState(userId, 'invalid', account.token);
      return true;
    }
    return false;
  }
  return true;
}

/**
 * サーバーの 目標歩数を 取りに行き、管理者が あとで 変えていれば この端末に 取りこむ（M-19）。
 * 送りきれていない 目標の変更が あるときは 取りに行かない（送ったあとで サーバーが あとのほうを 決める）。
 * 失敗しても 送る処理には 響かせない（関数が まだ サーバーに 入っていない ときも ふつうに 動く）
 */
async function pullGoal(userId: string): Promise<void> {
  const account = getAccount(userId);
  if (!account || account.state !== 'active' || !account.registered || hasPendingGoal(userId)) return;
  const res = await callRpc<RpcStatus & { dailyGoalSteps?: unknown; goalChangedAt?: unknown }>('hoho_pull_goal', { p_token: account.token });
  if (!res.ok || res.data.status !== 'ok') return;
  const server = parseServerGoal(res.data);
  const user = findUser(userId);
  // 待っている間に 本人が 目標を 変えたら 取りこまない
  if (!server || !user || hasPendingGoal(userId)) return;
  if (server.goalChangedAt !== null && shouldAdoptServerGoal(user, server, false)) {
    adoptServerGoal(userId, server.dailyGoalSteps, server.goalChangedAt);
  }
}

/** サーバーが 日ごとの 記録を 返すのは 400日分。それより すこし 新しい 日までを くらべる */
const SINCE_DAYS = 395;

function localSide(userId: string, asked: AppUser | null): LocalSide {
  const unsent = new Set<MergeItem>();
  if (hasPendingProfile(userId)) unsent.add('profile');
  if (hasPendingGoal(userId)) unsent.add('goal');
  for (const target of ['facility', 'careManager'] as const) if (hasPendingShare(userId, target)) unsent.add(target);
  return { mine: getSyncData().localDays[userId] ?? {}, unsent, asked, since: dayKey(addDays(now(), -SINCE_DAYS)) };
}

/**
 * サーバーの 記録を 取りに行き、この端末の 記録に 合わせる：ほかの端末で 歩いた分（冒険も 進む）、ほかの端末で 変えた
 * 見せる相手・プロフィール・目標、管理者が 変えた 目標・担当（H-03・M-19）。何度 取りこんでも 同じ結果に なる。
 * サーバーと 話せなかったら false。失敗しても 送る処理には 響かせない（関数が まだ サーバーに 入っていない ときは 目標だけを 取りに行く）
 */
async function pullUser(userId: string): Promise<boolean> {
  const account = getAccount(userId);
  if (!account || account.state !== 'active' || !account.registered) return true;
  const asked = findUser(userId);
  const res = await callRpc<RpcStatus>('hoho_pull_user', { p_token: account.token });
  // 関数が ない（404）ときだけ、前の版の サーバーとみる
  if (!res.ok && res.status !== 404) return false;
  if (res.ok && res.data.status === 'invalid_token') {
    setAccountState(userId, 'invalid', account.token);
    return true;
  }
  // 待っている間に べつの記録に まとめた（H-02）
  if (currentId(userId) !== userId) return true;
  const pulled = res.ok && res.data.status === 'ok' ? parsePulled(res.data.user, res.data.stepsTotal) : null;
  if (!res.ok || !pulled || pulled.userId !== userId) {
    noteOlder(userId, false);
    await pullGoal(userId);
    return true;
  }
  learnClock(res.data.now);
  if (typeof res.data.now === 'string') noteServerTime(userId, res.data.now);
  const side = localSide(userId, asked);
  reconcileDays(userId, account.token, mineOf(pulled.days), (date) => date >= side.since && !refusedDays.has(`${userId}:${date}`));
  const merged = mergeServerUser(pulled, side);
  if (merged) resendMissing(merged, pulled, side);
  clearSyncWarning(userId);
  noteServerName(userId, pulled.profile.name);
  // 目標を いつ 変えたかを 返さない 前の版の サーバー
  if (pulled.goalChangedAt === undefined) await pullGoal(userId);
  noteOlder(userId, res.data.hasOlder === true);
  // 入りなおした人は、聞かずに まとめる
  if (getAccount(userId)?.older === 'join') await joinOlder(userId);
  return true;
}

/** この端末で 変えたのに サーバーに 届いていなかった ものを 送りなおす（同じ変更は 1回だけ） */
const resent = new Set<string>();
function resendMissing(user: AppUser, pulled: PulledUser, side: LocalSide): void {
  const once = (item: MergeItem | 'game', changedAt: string | null | undefined) => {
    const key = `${user.id}:${item}:${changedAt}`;
    if (!changedAt || (item !== 'game' && side.unsent.has(item)) || resent.has(key)) return false;
    resent.add(key);
    return true;
  };
  const game = pulled.game as Partial<WireGame> | null;
  const { lap, totalSteps, pos } = user.game;
  const ahead = !game || compareGame(user.game, { totalSteps: Number(game.totalSteps), lap: Number(game.lap), pos: Number(game.pos) }) > 0;
  if (ahead && once('game', `${lap}-${totalSteps}-${pos}`)) trackGame(user);
  for (const target of ['facility', 'careManager'] as const) {
    const { agreed, changedAt } = user.shares[target];
    // 端末では「見せていない」のに サーバーでは 見える：やめたことが 届いていない
    if (!agreed && pulled.shares[target]?.agreed && once(target, changedAt)) trackShare(user.id, target, false, changedAt);
  }
  const { profile } = pulled;
  if (pulled.goalChangedAt !== undefined && user.dailyGoalSteps !== profile.dailyGoalSteps && isLater(user.goalChangedAt, pulled.goalChangedAt) && once('goal', user.goalChangedAt)) {
    trackGoal(user.id, user.dailyGoalSteps, user.goalChangedAt!);
  }
  if (pulled.profileChangedAt !== null && isLater(user.profileChangedAt, pulled.profileChangedAt) && once('profile', user.profileChangedAt)) {
    trackProfile(user, new Date(user.profileChangedAt!));
  }
}

export async function flush(): Promise<void> {
  if (serverConfig.status !== 'on') return;
  if (running) {
    rerun = true;
    return;
  }
  running = true;
  let failed = false;
  const pull = pullRequested;
  pullRequested = false;
  // 登録した すぐあと（先に 登録した 記録が あるか まだ わからない）と、サーバーが 受けとらなかった ものが ある ときは、いつでも 取りに行く
  const mustPull = (a: Account | null) => a?.lastSyncWarning || a?.older === undefined || a.older === 'join';
  try {
    finishJoins();
    for (const userId of Object.keys(getSyncData().accounts)) {
      if (!(await flushAccount(userId))) failed = true;
      else if (getAccount(userId)?.leaving) {
        if (!(await finishLogout(userId))) failed = true;
      } else if (pull || mustPull(getAccount(userId))) await pullUser(userId).catch(() => undefined);
    }
  } catch (e) {
    // 思わぬ失敗（保存できない など）でも 止めずに あとで やりなおす
    console.error('記録を サーバーに 送れませんでした', e);
    failed = true;
  } finally {
    running = false;
  }
  if (failed) {
    // 送れなかった人の 記録は 次に 送れたときに 取りに行く
    if (pull) pullRequested = true;
    const delay = nextDelay(backoff);
    backoff = nextBase(backoff);
    blockedUntil = Date.now() + delay;
    rerun = false;
    // 失敗の前に 入っていた 早い予定は 取りけして、待ち時間のあとに 1回だけ やりなおす
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
      dueAt = Infinity;
    }
    schedule(delay, true);
    return;
  }
  backoff = null;
  blockedUntil = 0;
  if (rerun) {
    rerun = false;
    schedule(0);
  }
}

/** 画面が隠れる・閉じるとき：ページが なくなっても 送りきる（keepalive）。送れたかは 見届けない（あとで もう一度 送っても 同じ結果） */
export function sendOnHide(): void {
  if (serverConfig.status !== 'on') return;
  const data = getSyncData();
  for (const [userId, account] of Object.entries(data.accounts)) {
    if (account.state !== 'active') continue;
    if (!account.registered) {
      if (account.register) {
        void callRpc<RpcStatus>('hoho_register_user', registerArgs(userId, account.token, account.register), { keepalive: true }).then((res) => {
          if (res.ok && res.data.status === 'ok') markRegistered(userId);
        });
      }
      continue;
    }
    const batch = takeBatch(data.outbox, userId, HIDE_BATCH);
    if (batch.length === 0) continue;
    void callRpc<RpcStatus>('hoho_push_changes', { p_token: account.token, p_changes: batch.map((item) => item.body) }, { keepalive: true }).then((res) => {
      if (res.ok && res.data.status === 'ok') pushed(userId, batch, res.data);
    });
  }
}

/** アプリを開いたときに 1回 呼ぶ。サーバーに つながらない設定のときは 何もしない */
export function startSync(): void {
  if (started || serverConfig.status !== 'on') return;
  started = true;
  onQueued((urgent) => schedule(urgent ? 0 : QUEUE_DELAY_MS));
  window.addEventListener('online', () => {
    requestPull();
    schedule(0, true);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    requestPull();
    schedule(0);
  });
  window.setInterval(() => {
    requestPull();
    schedule(0);
  }, POLL_MS);
  schedule(0);
}

// ---------- ログアウト ----------

/**
 * この端末から ログアウトした人の 片づけを はじめる（監査 C-03）。画面は 待たせない。
 * まだ送っていない分（歩数・見せるのを やめた など）を 送りおえてから、合言葉を 失効させて この端末の 記録を 消す（finishLogout）。
 * つながらないときは しるしだけ 残り、つぎに つながったときや 開いたときに つづきを する
 */
export function logoutFromServer(userId: string): void {
  if (serverConfig.status !== 'on' || !getAccount(userId)) return;
  setLeaving(userId, true);
  schedule(0, true);
}

/**
 * ログアウトした人の 合言葉を サーバーで 失効させ、この端末から 合言葉と 利用者の記録を 消す。通信の失敗なら false（あとで やりなおす）。
 * サーバーに 記録が そろっていない人（登録が 通らなかった・合言葉が 使えない・送りのこしが ある）は、記録を なくさないよう 消さない
 */
async function finishLogout(userId: string): Promise<boolean> {
  const loggedIn = () => getStore().sessionUserId === userId;
  // 入りなおした人は 片づけずに 使いつづける。合言葉が もう 使えなければ 新しい合言葉で つなぎなおす
  const stay = async () => {
    setLeaving(userId, false);
    const user = findUser(userId);
    if (user) await reconnectAfterLocalLogin(user, credentialsOf(user));
    return true;
  };
  /** 送りおえて、いつでも 片づけられる人 */
  const ready = () => {
    const a = getAccount(userId);
    return a?.state === 'active' && a.registered && !getSyncData().outbox.some((x) => x.userId === userId) ? a : null;
  };
  if (loggedIn()) return stay();
  if (currentId(userId) !== userId) {
    // べつの記録に まとめた人（H-02）。歩いた分は もう うつしてあるので、登録が 通っていなければ そのまま 消す
    if (getAccount(userId)?.state !== 'active') removeAccount(userId);
  } else if (ready()) {
    // つぎに 入ると、先に 登録した 記録に つながる。「ちがう人です」と 答えた人の 記録は、もう 取りもどせないので 消さない
    if (ready()?.older === 'apart') return true;
    // 消す前に、歩いた分が ぜんぶ 届いているかと、先に 登録した 記録が ないかを 確かめる。あれば まとめてから 片づける（H-02）
    if (!(await pullUser(userId))) return false;
    if (loggedIn()) return stay();
    if (getAccount(userId)?.older === 'ask') return (await joinOlder(userId)).status !== 'offline';
  }
  const account = ready();
  if (!account) return true;
  const res = await callRpc<RpcStatus>('hoho_revoke_token', { p_token: account.token });
  if (!res.ok) return false;
  if (loggedIn()) {
    // 失効させている間に 入りなおした
    setAccountState(userId, 'invalid');
    return stay();
  }
  removeAccount(userId);
  removeAppUser(userId);
  return true;
}

// ---------- 同じ人の 2つの 記録を まとめる（H-02） ----------
//
// 前に 登録したことを わすれて もう一度 登録すると、つぎに 入ったとき 先に 登録した 記録に つながり（サーバーの 決まり）、
// あとから 歩いた分が 見えなくなる。そうなる前に、この端末で 歩いた分を 先の 記録へ まとめる。
// 登録の ときには「もう います」と 知らせない（文字を 1つずつ ためして 当てられる 穴に なる）。登録が すんだ 本人にだけ、
// サーバーが hasOlder で 教える

const credentialsOf = (user: AppUser): LoginCredentials => ({ name: user.name, birthday: user.birthday, letter: user.letter });

/** とちゅうで 止まっていたら、つづきを する */
function finishJoins(): void {
  for (const id of Object.keys(getSyncData().joined)) if (findUser(id)) joinUsers(id, currentId(id));
}

/**
 * この端末に いる 同じ人（from と、お名前・誕生日・文字が ぜんぶ 同じ人）の 記録を userId の 記録に まとめる。
 * 「ちがう人です」と 答えた人は そのまま
 */
function joinSameUsers(userId: string, credentials: LoginCredentials, from?: string): void {
  const ids = new Set([...(from ? [from] : []), ...findSameUsers(credentials, { includeSamples: false }).map((u) => u.id)]);
  for (const id of ids) {
    const other = findUser(id);
    if (!other || id === userId || getAccount(id)?.older === 'apart') continue;
    for (const target of ['facility', 'careManager'] as const) {
      // さいごの 登録で 見せないと 決めていれば、まとめた 記録も 見せない
      const share = findUser(userId)?.shares[target];
      if (share?.agreed && !other.shares[target].agreed && isLater(other.shares[target].changedAt, share.changedAt)) setShare(userId, target, false);
    }
    joinAccount(id, userId, other.ownDays ?? other.days);
    joinUsers(id, userId);
  }
}

/** 先に 登録した 記録の つづきから はじめる：その 記録に 入り、この端末で 歩いた分を まとめる */
export async function joinOlder(userId: string): Promise<ServerLoginOutcome> {
  const user = findUser(userId);
  if (!user) return { status: 'mismatch' };
  return loginOnServer({ ...credentialsOf(user), name: getAccount(userId)?.name ?? user.name }, userId);
}

// ---------- ログイン ----------

/** 取りこんだ 記録の いちばん 新しい 日時（このあと 変えたことは、これより あと） */
function latestTime(p: PulledUser): string | undefined {
  const times = [p.lastReceivedAt, p.profileChangedAt, p.goalChangedAt, p.shares.facility?.changedAt, p.shares.careManager?.changedAt];
  return times.reduce<string | undefined>((last, at) => (at && isLater(at, last) ? at : last), undefined);
}

export type ServerLoginOutcome = { status: 'ok' } | { status: 'mismatch' } | { status: 'wait'; seconds: number } | { status: 'offline' };

/**
 * この端末に 記録が ない人が 入るとき：サーバーに 名前・誕生日（・文字）を 送り、合えば 記録を この端末に 取りこむ。
 * どれが合わなかったかは 返さない（N-13）。まちがいが つづくと サーバーが 待たせる（status: wait）。
 * from：この端末に いる この人が 入りなおした とき。サーバーの 記録が べつの ID なら、そちらへ まとめる（H-02）
 */
export async function loginOnServer(credentials: LoginCredentials, from?: string): Promise<ServerLoginOutcome> {
  const token = newToken();
  const res = await callRpc<RpcStatus>('hoho_login_user', {
    p_name: credentials.name,
    p_birthday: birthdayText(credentials.birthday),
    p_letter: credentials.letter,
    p_device_id: getDeviceId(),
    p_token: token,
  });
  if (!res.ok) return { status: 'offline' };
  if (res.data.status === 'wait') return { status: 'wait', seconds: Math.max(1, Math.floor(Number(res.data.seconds)) || 60) };
  if (res.data.status !== 'ok') return { status: 'mismatch' };
  const pulled = parsePulled(res.data.user);
  // 形のちがう返事は 使わない（こわれた記録を 端末に 入れない）
  if (!pulled) return { status: 'offline' };
  const { userId } = pulled;
  const before = findUser(userId);
  // 送る分の 台帳が なくなっていた（保存が こわれた など）ときは、端末の 表示と サーバーの ちがいから つくりなおす
  const lost = before !== null && !getSyncData().localDays[userId];
  const days = lost ? lostDays(before.days, pulled.days, dayKey(addDays(now(), -SINCE_DAYS))) : {};
  adoptAccount(userId, token, mineOf(pulled.days), { serverAt: latestTime(pulled), name: pulled.profile.name, days });
  if (lost) alignOwnDays(userId);
  // 入りなおしの 返事を 待つ間に ログアウトしていたら、記録だけ まとめて 片づける
  const enter = from === undefined || getStore().sessionUserId === from;
  adoptServerUser(pulled, localSide(userId, null), false);
  joinSameUsers(userId, credentials, from);
  if (enter) loginAs(userId);
  else if (getStore().sessionUserId !== userId) setLeaving(userId, true);
  // この端末の ゲームのほうが 進んでいれば 送る（サーバーは 進んでいるほうを 残すので、同じでも かまわない）
  trackGame(findUser(userId)!);
  schedule(0, true);
  return { status: 'ok' };
}

/**
 * この端末にいる人で 入ったあと、サーバーと つながっていない人なら 裏で つなぎなおす。
 * - 合言葉を サーバーが 知らない（invalid）・送る記録が こわれて 合言葉が ない：サーバーで ログインして 取りこみなおす
 * - サーバーに いない人（つながらない設定のときに 登録した人・サーバーから いなくなった人）：この端末の 記録で いま 登録する
 * 同じ人の べつの記録が あれば、聞かずに まとめる（H-02）
 */
export async function reconnectAfterLocalLogin(user: AppUser, credentials: LoginCredentials): Promise<void> {
  if (user.sample) return;
  if (serverConfig.status !== 'on') return joinSameUsers(user.id, credentials);
  if (!isUuid(user.id)) return;
  const account = getAccount(user.id);
  if (account && account.state !== 'invalid') {
    joinSameUsers(user.id, credentials);
    if (account.older === 'ask') await joinOlder(user.id);
    else joinWhenFound(user.id);
    return;
  }
  // 「ちがう人です」と 答えた人は、入りなおすと 先に 登録した人に つながってしまう。この端末の中だけで 使う
  if (account?.older === 'apart') return;
  // 合言葉が 使えない間に お名前を 変えた人は、サーバーでは まだ 前の お名前
  const known = account?.name ?? credentials.name;
  let result = await loginOnServer({ ...credentials, name: known }, user.id);
  if (result.status === 'mismatch' && normalizeName(known) !== normalizeName(credentials.name)) result = await loginOnServer(credentials, user.id);
  const latest = findUser(user.id);
  if (result.status !== 'mismatch' || !latest) return;
  const lost = !getSyncData().localDays[user.id];
  trackRegister(latest);
  if (lost) alignOwnDays(user.id);
}

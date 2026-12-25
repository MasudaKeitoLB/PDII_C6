// ともだち（S-03）・いっしょに歩く会（S-04）・ありがとう（S-05）の 記録を 受けとり、画面に わたす。
// つながる 設定では サーバーの RPC（hoho_social_…）、つながらない 設定と 見本の 利用者では 端末の 中の 見本（socialDemo.ts）。
// どちらも 同じ 名前・同じ 返事なので、画面は どちらかを 気にしなくてよい。
//
// 相手の 記録は 端末に 保存しない。前に 受けとったものが あれば、つながらない間も そのまま 見せる（この ページを 開いている間だけ）。

import { callRpc } from './server.ts';
import { serverConfig } from './serverConfig.ts';
import { playOf } from './play.ts';
import { demoCall, normalizeDemo, type DemoArgs } from './socialDemo.ts';
import { parseHome, replyStatus, type SocialHome } from './socialParse.ts';
import { NOTHING_SEEN, readDemo, readSeen, seenAfterLoad, seenThanks, writeDemo, writeSeen, type SocialSeen } from './socialSeen.ts';
import { findUser, getStore } from './store.ts';
import { getAccount, setAccountState } from './syncQueue.ts';
import type { AppUser } from './types.ts';

/**
 * loading：はじめて 読んでいる／ready：使える／offline：つながらない（前の 記録が あれば それを 見せる）／
 * expired：入りなおしが いる／unavailable：この人の 記録が サーバーに ない・サーバーの 準備が まだ
 */
export type SocialPhase = 'loading' | 'ready' | 'offline' | 'expired' | 'unavailable';

export interface SocialView {
  userId: string | null;
  /** 見本の 相手と 会で 動いているか */
  demo: boolean;
  phase: SocialPhase;
  home: SocialHome | null;
  seen: SocialSeen;
  /** ボタンを 押した 返事を 待っているか */
  busy: boolean;
}

export type SocialAction =
  | 'number'
  | 'request'
  | 'answer'
  | 'remove'
  | 'block'
  | 'unblock'
  | 'thank'
  | 'thank_club'
  | 'clubs'
  | 'club_find'
  | 'club_create'
  | 'club_join'
  | 'club_leave';

/** status は サーバーの 返事（ok・limit など）か、offline・expired・unavailable・busy */
export interface SocialReply {
  status: string;
  data: unknown;
}

const EMPTY: SocialView = { userId: null, demo: true, phase: 'loading', home: null, seen: NOTHING_SEEN, busy: false };

let view: SocialView = EMPTY;
/** 読みこみの 番号。あとから はじめた 読みこみだけを 画面に 出す */
let loadSeq = 0;
const listeners = new Set<() => void>();

export const getSocial = (): SocialView => view;
export function subscribeSocial(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
function setView(patch: Partial<SocialView>): void {
  view = { ...view, ...patch };
  for (const fn of listeners) fn();
}

export const isDemoSocial = (user: Pick<AppUser, 'sample'>): boolean => serverConfig.status !== 'on' || user.sample;

const knownIds = () => getStore().users.map((u) => u.id);

type Sent = { ok: true; data: unknown } | { ok: false; phase: 'offline' | 'expired' | 'unavailable' };

/** 1回 送る。見本か サーバーかは ここだけで 分かれる */
async function send(user: AppUser, name: string, args: DemoArgs): Promise<Sent> {
  if (isDemoSocial(user)) {
    const { state, reply } = demoCall(normalizeDemo(readDemo(user.id)), name, args, { at: new Date(), totalSteps: user.game.totalSteps });
    writeDemo(user.id, state, knownIds());
    return { ok: true, data: reply };
  }
  const account = getAccount(user.id);
  if (!account || account.state === 'invalid') return { ok: false, phase: 'expired' };
  if (account.state === 'rejected') return { ok: false, phase: 'unavailable' };
  // 登録が まだ サーバーに とどいていない（圏外で 登録した など）。とどいたら 使える
  if (!account.registered) return { ok: false, phase: 'offline' };
  const res = await callRpc(`hoho_social_${name}`, { p_token: account.token, ...args });
  // 404 は サーバーに この関数が まだ ない（SQL を 流す前）。電波の せいでは ないので、使えないと 伝える
  if (!res.ok) return { ok: false, phase: res.status === 404 ? 'unavailable' : 'offline' };
  if (replyStatus(res.data) === 'invalid_token') {
    // 待っている間に 入りなおして 合言葉が 新しくなっていたら、新しいほうは 消さない
    if (getAccount(user.id)?.token === account.token) setAccountState(user.id, 'invalid');
    return { ok: false, phase: 'expired' };
  }
  return { ok: true, data: res.data };
}

/** 画面に 出すものを 受けとる（画面を 開いたとき・もどったとき・ボタンを 押したあと） */
export async function loadSocial(userId: string): Promise<void> {
  const user = findUser(userId);
  if (!user) return;
  if (view.userId !== userId || view.demo !== isDemoSocial(user)) {
    setView({ ...EMPTY, userId, demo: isDemoSocial(user), seen: readSeen(userId) });
  }
  loadSeq += 1;
  const seq = loadSeq;
  const { hat, cloth, tool } = playOf(user).look;
  const res = await send(user, 'home', { p_look: { hat, cloth, tool } });
  if (seq !== loadSeq || view.userId !== userId) return;
  const home = res.ok ? parseHome(res.data) : null;
  if (!home) {
    setView({ phase: res.ok ? 'offline' : res.phase });
    return;
  }
  const seen = seenAfterLoad(view.seen, home);
  if (seen !== view.seen) writeSeen(userId, seen, knownIds());
  setView({ phase: 'ready', home, seen });
}

/** ボタンを 押したとき。返事を 待つ間は つぎの 1回を 受けつけない。おわったら 画面の 記録を 受けとりなおす */
export async function socialAct(userId: string, name: SocialAction, args: DemoArgs = {}): Promise<SocialReply> {
  const user = findUser(userId);
  if (!user || view.busy) return { status: 'busy', data: null };
  setView({ busy: true });
  try {
    const res = await send(user, name, args);
    if (!res.ok) {
      // つながらないときは 押した 所に 知らせる（画面は そのまま）
      if (res.phase !== 'offline' && view.userId === userId) setView({ phase: res.phase });
      return { status: res.phase, data: null };
    }
    const status = replyStatus(res.data);
    if (status === null) return { status: 'offline', data: null };
    if (name !== 'clubs' && name !== 'club_find') await loadSocial(userId);
    return { status, data: res.data };
  } finally {
    setView({ busy: false });
  }
}

function markSeen(userId: string, next: (seen: SocialSeen, home: SocialHome) => SocialSeen): void {
  if (view.userId !== userId || !view.home) return;
  const seen = next(view.seen, view.home);
  if (seen === view.seen) return;
  writeSeen(userId, seen, knownIds());
  setView({ seen });
}
/** とどいた ありがとうを 見た */
export const markThanksSeen = (userId: string): void => markSeen(userId, (seen, home) => seenThanks(seen, home.thanks));
/** できた てまりを 見た */
export const markTemariSeen = (userId: string): void =>
  markSeen(userId, (seen, home) => (home.club && home.club.made !== seen.club?.made ? { ...seen, club: { number: home.club.number, made: home.club.made } } : seen));

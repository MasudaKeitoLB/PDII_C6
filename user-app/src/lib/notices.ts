// お知らせ（S-12）。1日 1回まで・朝8時〜夜7時・はじめは 切。アプリを 開いている 間だけ（サーバーからの 通知は 作らない）。
// せかす ことばは 使わない（N-11）。ほかの 担当は notifyOnce だけを 呼ぶ。
//
// 見せ方：いつも アプリの中の お知らせ（ホームの 上と「お知らせの 設定」）に 残す。
// スマホの 通知は、本人が ゆるしていて、ほかの 画面を 見ている ときだけ 出す（アプリを 見ている 間は 二重に 出さない）。

import { useSyncExternalStore } from 'react';
import { dayKey, now } from './dates.ts';
import { newUuid } from './ids.ts';
import { playOf, type NoticePrefs } from './play.ts';
import { readJson, removeKey, writeJson } from './storage.ts';
import { findUser, getStore, onReset, subscribe as subscribeStore, updatePlay } from './store.ts';

export type NoticeKind = 'goal' | 'quest' | 'thanks';
export const NOTICE_KINDS: { kind: NoticeKind; label: string; note: string }[] = [
  { kind: 'goal', label: '目標に とどいた とき', note: '今日の 目標歩数に とどいたら お知らせします' },
  { kind: 'quest', label: 'おだいが はじまる とき', note: '新しい おだいが はじまった日に お知らせします' },
  { kind: 'thanks', label: 'ありがとうが とどいた とき', note: 'ともだちから とどいたら お知らせします' },
];

/** お知らせを 出す 時間（案）。from時から to時の 前まで */
export const NOTICE_HOURS = { from: 8, to: 19 } as const;
const KEEP = 10;
const KEYS = 200;
const KEY = 'hoho.notices.v1';

export interface Notice {
  id: string;
  kind: NoticeKind;
  text: string;
  at: string;
  /** ホームで「わかりました」を 押したか */
  read: boolean;
}

export interface NoticeLog {
  /** さいごに 出した 日 */
  lastDay: string | null;
  /** もう 出した できごと（kind:key） */
  keys: string[];
  list: Notice[];
}
const EMPTY: NoticeLog = { lastDay: null, keys: [], list: [] };

export type NoticeDecision = 'show' | 'off' | 'seen' | 'night' | 'today';

/** 出してよいか。出さなかった ときは 何も 残さない（夜に 呼ばれた お知らせも、昼に もう一度 呼ばれたら 出せる） */
export function decideNotice(prefs: NoticePrefs, log: NoticeLog, kind: NoticeKind, key: string, at: Date): NoticeDecision {
  if (!prefs[kind]) return 'off';
  if (log.keys.includes(`${kind}:${key}`)) return 'seen';
  if (at.getHours() < NOTICE_HOURS.from || at.getHours() >= NOTICE_HOURS.to) return 'night';
  if (log.lastDay === dayKey(at)) return 'today';
  return 'show';
}

// ---------- 残す ----------

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isKind = (v: unknown): v is NoticeKind => v === 'goal' || v === 'quest' || v === 'thanks';

function readLog(raw: unknown): NoticeLog {
  if (!isObject(raw)) return EMPTY;
  return {
    lastDay: typeof raw.lastDay === 'string' ? raw.lastDay : null,
    keys: Array.isArray(raw.keys) ? raw.keys.filter((k): k is string => typeof k === 'string') : [],
    list: Array.isArray(raw.list)
      ? raw.list.filter((n): n is Notice => isObject(n) && typeof n.id === 'string' && isKind(n.kind) && typeof n.text === 'string' && typeof n.at === 'string' && !Number.isNaN(Date.parse(n.at)) && typeof n.read === 'boolean')
      : [],
  };
}

let logs: Record<string, NoticeLog> | null = null;
function getLogs(): Record<string, NoticeLog> {
  if (!logs) {
    const raw = readJson<unknown>(KEY, {});
    logs = Object.fromEntries(Object.entries(isObject(raw) ? raw : {}).map(([id, log]) => [id, readLog(log)]));
  }
  return logs;
}
const listeners = new Set<() => void>();
function save(next: Record<string, NoticeLog>): void {
  logs = next;
  writeJson(KEY, next);
  listeners.forEach((l) => l());
}

export const getNoticeLog = (userId: string): NoticeLog => getLogs()[userId] ?? EMPTY;
export function useNoticeLog(userId: string): NoticeLog {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => getNoticeLog(userId),
  );
}

/**
 * お知らせを 1回だけ 出す。設定が 切・もう 出した・夜・今日は もう 出した ときは 何も しない。
 * key は できごとの しるし（例：目標なら 日付、おだいなら おだいの id）。同じ key では 2回 出さない
 */
export function notifyOnce(userId: string, kind: NoticeKind, key: string, text: string): void {
  const user = findUser(userId);
  if (!user) return;
  const log = getNoticeLog(userId);
  const at = now();
  if (decideNotice(playOf(user).notices, log, kind, key, at) !== 'show') return;
  const notice: Notice = { id: newUuid(), kind, text, at: at.toISOString(), read: false };
  save({ ...getLogs(), [userId]: { lastDay: dayKey(at), keys: [...log.keys, `${kind}:${key}`].slice(-KEYS), list: [notice, ...log.list].slice(0, KEEP) } });
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') void showOnDevice(text);
}

/** ホームの お知らせを しまう（「お知らせの 設定」には 残る） */
export function markNoticesRead(userId: string): void {
  const log = getNoticeLog(userId);
  if (log.list.every((n) => n.read)) return;
  save({ ...getLogs(), [userId]: { ...log, list: log.list.map((n) => ({ ...n, read: true })) } });
}

export function setNoticePref(userId: string, kind: NoticeKind, on: boolean): void {
  updatePlay(userId, (play) => ({ ...play, notices: { ...play.notices, [kind]: on, changedAt: now().toISOString() } }));
}

// ---------- スマホの 通知 ----------

/**
 * ask：ゆるしを 求められる／granted：ゆるされている／denied：ことわられている／
 * ios-home：iPhone で ホーム画面に 足していないので 使えない／unsupported：この ブラウザでは 使えない
 */
export type DeviceNotice = 'ask' | 'granted' | 'denied' | 'ios-home' | 'unsupported';

export interface NoticeEnv {
  /** Notification.permission。Notification が 無い ブラウザは null */
  permission: string | null;
  os: 'ios' | 'android' | 'other';
  /** ホーム画面の アイコンから 開いているか */
  standalone: boolean;
}

export function deviceNotice({ permission, os, standalone }: NoticeEnv): DeviceNotice {
  if (permission === null) return os === 'ios' && !standalone ? 'ios-home' : 'unsupported';
  if (permission === 'granted') return 'granted';
  return permission === 'denied' ? 'denied' : 'ask';
}

export function readNoticeEnv(os: NoticeEnv['os']): NoticeEnv {
  let standalone = false;
  try {
    standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  } catch {
    // 調べられない ときは ブラウザの 中と みなす
  }
  const supported = 'Notification' in window && window.isSecureContext;
  return { permission: supported ? Notification.permission : null, os, standalone };
}

/** ゆるしを 求める。ボタンを 押した その場で 呼ぶ（押していないのに 出すと ブラウザが とめるため） */
export async function askDeviceNotice(os: NoticeEnv['os']): Promise<DeviceNotice> {
  try {
    await Notification.requestPermission();
  } catch {
    // 求められない ブラウザは 今の 状態の まま
  }
  return deviceNotice(readNoticeEnv(os));
}

async function showOnDevice(text: string): Promise<void> {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const options: NotificationOptions = { body: text, lang: 'ja', tag: 'hoho' };
    // Android と iPhone は 裏方（service worker）からしか 出せない。無ければ ふつうの 出し方を する
    const worker = await navigator.serviceWorker?.getRegistration();
    if (worker) await worker.showNotification('歩歩〜HoHo〜', options);
    else new Notification('歩歩〜HoHo〜', options);
  } catch {
    // 出せなくても アプリの中の お知らせには 残っている
  }
}

// ---------- かたづけ ----------

onReset(() => {
  removeKey(KEY);
  logs = {};
  listeners.forEach((l) => l());
});

// ログアウトして この端末から 消えた人の 分は 残さない
subscribeStore(() => {
  const left = new Set(getStore().users.map((u) => u.id));
  const kept = Object.entries(getLogs()).filter(([id]) => left.has(id));
  if (kept.length < Object.keys(getLogs()).length) save(Object.fromEntries(kept));
});

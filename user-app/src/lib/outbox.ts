// 送信待ち（サーバーに まだ届いていない変更）の 中身の 扱い。
// ブラウザにも React にも 頼らないので、node --test で そのまま確かめられる。
//
// - 同じ項目（key）は 1件だけ。あたらしい値で 上書きする（例：その日の合計歩数）
// - 送っている間に 値が かわった項目は、送れても 消さない（rev が ちがうので 残る）
// - 1回に送るのは 200件まで

import { compareGame, isLater, type WireGame, type WireProfilePatch } from './syncMerge.ts';
import type { ShareTarget } from './types.ts';

/** after：変える前に、さいごに サーバーと 話した日時。サーバーは これより 前の 変更とは みなさない（端末の時計が おくれていても 届く。M-05） */
interface Changed {
  changedAt: string;
  after?: string;
}

export type ChangeBody =
  // joined：同じ人の べつの記録から まとめた 歩数（H-02）。まとめた 先に 登録する 前の 日でも、サーバーは 歩いた日の まま 受けとる
  | { type: 'day'; date: string; steps: number; at: string; joined?: true }
  | { type: 'game'; game: WireGame; at: string }
  | ({ type: 'profile'; profile: WireProfilePatch } & Changed)
  // 目標歩数だけは 別に送る（管理者も 変えるので、ほかの項目の 変更で 上書きしないように。サーバーは 目標の 変更日時で くらべる）
  | ({ type: 'goal'; dailyGoalSteps: number } & Changed)
  | ({ type: 'share'; target: ShareTarget; agreed: boolean } & Changed);

/** 変えた日時で くらべる 変更（見せる相手・目標・プロフィール） */
export type DatedChange = Extract<ChangeBody, Changed>;

export interface OutboxItem {
  /** 項目の名前（同じ名前は 1件にまとめる） */
  key: string;
  userId: string;
  body: ChangeBody;
  /** 上書きされるたびに 1ふえる */
  rev: number;
}

export const BATCH_MAX = 200;

export function itemKey(userId: string, body: ChangeBody): string {
  switch (body.type) {
    case 'day':
      return `day:${userId}:${body.date}`;
    case 'game':
      return `game:${userId}`;
    case 'profile':
      return `profile:${userId}`;
    case 'goal':
      return `goal:${userId}`;
    case 'share':
      return `share:${userId}:${body.target}`;
  }
}

/** 変更を 積む。同じ key があれば 置きかえて rev を 1ふやす */
export function upsertItem(list: OutboxItem[], userId: string, body: ChangeBody): OutboxItem[] {
  const key = itemKey(userId, body);
  const i = list.findIndex((x) => x.key === key);
  if (i < 0) return [...list, { key, userId, body, rev: 1 }];
  const next = [...list];
  next[i] = { key, userId, body, rev: list[i].rev + 1 };
  return next;
}

/** その人の分を 古い順に 200件まで取り出す */
export function takeBatch(list: OutboxItem[], userId: string, max = BATCH_MAX): OutboxItem[] {
  return list.filter((x) => x.userId === userId).slice(0, max);
}

/**
 * 同じ項目の 2つの 変更の うち、a が あとの ものか。歩数は 端末の 合計なので 大きいほう、ゲームは 先へ 進んでいるほう、ほかは 変えた日時で くらべる
 */
export function isNewer(a: ChangeBody, b: ChangeBody): boolean {
  if (a.type === 'day') return b.type === 'day' && a.steps > b.steps;
  if (a.type === 'game') return b.type === 'game' && compareGame(a.game, b.game) > 0;
  return 'changedAt' in b && isLater(a.changedAt, b.changedAt);
}

/**
 * 送れた項目を 消す。送っている間に 変わったものは 残す。
 * 2つのタブで 同時に 変えると 同じ rev に ちがう中身が 入ることが あるので、中身も くらべる
 */
export function ackItems(list: OutboxItem[], sent: OutboxItem[]): OutboxItem[] {
  return list.filter((x) => !sent.some((s) => s.key === x.key && s.rev === x.rev && JSON.stringify(s.body) === JSON.stringify(x.body)));
}

export const RETRY_FIRST_MS = 2_000;
export const RETRY_MAX_MS = 300_000;

/** 失敗したあと 次に送るまでの 待ち時間：2秒から 2倍ずつ、最大5分。±20% ゆらがせる（みんなが 同時に 送りなおさないため） */
export function nextDelay(previous: number | null, rand: () => number = Math.random): number {
  const base = previous === null ? RETRY_FIRST_MS : Math.min(RETRY_MAX_MS, previous * 2);
  return Math.round(base * (0.8 + rand() * 0.4));
}

/** nextDelay の ゆらぎを のぞいた 基準の長さ（次の 2倍の もとにする） */
export function nextBase(previous: number | null): number {
  return previous === null ? RETRY_FIRST_MS : Math.min(RETRY_MAX_MS, previous * 2);
}

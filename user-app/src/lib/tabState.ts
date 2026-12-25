// 1つの 保存キーを、いくつかの タブで いっしょに 使うための 入れもの（監査 H-03）。React を 読まない。
//
// - 変えるときは、いつも 保存してある いちばん 新しい 中身を 読みなおし、そこに 変更を 当てて 書く。
//   自分が 前に 読んだ 古い中身で、ほかのタブの 変更を 上書きしない
// - ほとんど 同時に 書くと、あとから 書いたタブが 先のタブの 変更を 消すことが ある。そこで 保存する中身に
//   「どのタブの 何番目の 変更まで 入っているか」（tabs）を つけておく。ほかのタブが 書いたと 知ったとき、
//   自分の 変更が 入っていなければ 当てなおす。入っていれば 当てない（歩数が 二重に ならない）
// - 保存できない 環境でも、メモリの 中身で そのまま 動きつづける

import { newUuid } from './ids.ts';
import { parseJson, readText, writeText } from './storage.ts';

/**
 * 最新の 中身（latest）を 受けとって、変えた 中身を 返す。変えることが なければ latest を そのまま 返す（書かない・知らせない）。
 * ほかのタブと 書きこみが 重なると、あとで もう一度 当てる（again が true）。同じ値に なるように、latest と 決まった値だけで 計算し、
 * もっと あとに 変わった 項目は 古い値に もどさない
 */
export type Change<T> = (latest: T, again: boolean) => T;

export interface TabState<T> {
  get(): T;
  /** 最新の 中身に 変更を 当てて 保存する。変えたあとの 中身を 返す */
  update(change: Change<T>): T;
  /** ほかのタブで 変わっていれば 読みなおす */
  refresh(): T;
  /** まだ 1度も 保存していなければ 保存する（サーバーに 名のる 端末の ID を、タブごとに ちがう ものに しないため） */
  ensureSaved(): T;
  subscribe(listener: () => void): () => void;
}

/** 当てなおすために 覚えておく 変更の 数 */
const KEEP_CHANGES = 2000;
/** しるし（tabs）を 残す タブの 数。開きなおすたびに 1つ ふえるので、長く 書いていない ものから 消す */
const KEEP_TABS = 200;

type Tabs = Record<string, number>;

/** しるしを 読む。ないとき（前の版が 書いた・だれも 書いていない）は null */
function tabsOf(value: unknown): Tabs | null {
  const raw = typeof value === 'object' && value !== null ? (value as { tabs?: unknown }).tabs : undefined;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  return Object.fromEntries(Object.entries(raw).filter((e): e is [string, number] => typeof e[1] === 'number'));
}

export function tabState<T extends object>(
  key: string,
  /** 保存してあった 値（なければ null）を いまの形に 直す */
  parse: (raw: unknown) => T,
): TabState<T> {
  const me = newUuid().slice(0, 13);
  const listeners = new Set<() => void>();
  let changes: { no: number; change: Change<T> }[] = [];
  let count = 0;

  let text = readText(key);
  const first = parseJson<unknown>(text, null);
  let state = parse(first);
  let tabs: Tabs = tabsOf(first) ?? {};

  /** ほかのタブが 書いた 中身を 読む。自分の 変更が ぬけていれば 当てなおす */
  function pull(): { changed: boolean; reapplied: boolean } {
    const latest = readText(key);
    if (latest === text) return { changed: false, reapplied: false };
    text = latest;
    const raw = parseJson<unknown>(latest, null);
    state = parse(raw);
    const seen = tabsOf(raw);
    tabs = seen ?? {};
    // しるしが ない・古いしるしを 消したあと かもしれない ときは、自分の 変更が 入っているか わからない。二重に しないよう 当てなおさない
    if (!seen || (!(me in seen) && Object.keys(seen).length >= KEEP_TABS)) changes = [];
    const missing = changes.filter((c) => c.no > (tabs[me] ?? 0));
    for (const c of missing) state = c.change(state, true);
    return { changed: true, reapplied: missing.length > 0 };
  }

  function save(): void {
    const { [me]: _old, ...others } = tabs;
    tabs = Object.fromEntries([...Object.entries(others).slice(-(KEEP_TABS - 1)), [me, count]]);
    // 書けなかったときも、つぎに 読めば いま 書いた 値が 返る（storage.ts）
    text = JSON.stringify({ ...state, tabs });
    writeText(key, text);
  }

  const notify = () => listeners.forEach((l) => l());

  function refresh(): T {
    const { changed, reapplied } = pull();
    if (reapplied) save();
    if (changed) notify();
    return state;
  }

  function update(change: Change<T>): T {
    const { changed, reapplied } = pull();
    const next = change(state, false);
    const mine = next !== state;
    if (mine) {
      state = next;
      count += 1;
      changes = [...changes, { no: count, change }].slice(-KEEP_CHANGES);
    }
    if (mine || reapplied) save();
    if (mine || changed) notify();
    return state;
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (e) => {
      if (e.key === key || e.key === null) refresh();
    });
    // 「もどる」で 生きかえった ページには、止まっていた間の 知らせが 来ない
    window.addEventListener('pageshow', refresh);
  }
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', refresh);

  return {
    get: () => state,
    update,
    refresh,
    ensureSaved() {
      refresh();
      if (text === null) save();
      return state;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

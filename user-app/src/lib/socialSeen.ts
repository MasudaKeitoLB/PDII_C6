// ともだち・歩く会・ありがとうで、この端末に 残すもの：見おわった しるし（ありがとう・できた てまり）と、見本の 状態。
// 相手の 呼び名などは 残さない（つながる 設定では、開くたびに サーバーから 受けとる）。

import type { Club, ReceivedThanks, SocialHome } from './socialParse.ts';
import { readJson, removeKey, writeJson } from './storage.ts';

export const SEEN_KEY = 'hoho.social.seen.v1';
export const DEMO_KEY = 'hoho.social.demo.v1';

export interface SocialSeen {
  /** さいごに 見た ありがとうの 日時 */
  thanksAt: string | null;
  /** さいごに 見た 会と、そのときまでに できていた てまりの 数 */
  club: { number: string; made: number } | null;
}

export const NOTHING_SEEN: SocialSeen = { thanksAt: null, club: null };

/** まだ 見ていない ありがとう */
export function unseenThanks(seen: SocialSeen, thanks: readonly ReceivedThanks[]): ReceivedThanks[] {
  const last = seen.thanksAt === null ? -Infinity : Date.parse(seen.thanksAt);
  return thanks.filter((t) => Date.parse(t.at) > last);
}

/** 会を さいごに 見てから できた てまりの 数（はじめて 見る 会は 0。入る前に できていた 分は お祝いしない） */
export function newTemari(seen: SocialSeen, club: Club | null): number {
  return club && seen.club?.number === club.number ? Math.max(0, club.made - seen.club.made) : 0;
}

/** 返事を 受けとったとき：はじめて 見る 会なら、いまの 数を しるしに する。ぬけた 会の しるしは 消す */
export function seenAfterLoad(seen: SocialSeen, home: SocialHome): SocialSeen {
  if (!home.club) return seen.club ? { ...seen, club: null } : seen;
  return seen.club?.number === home.club.number ? seen : { ...seen, club: { number: home.club.number, made: home.club.made } };
}

export function seenThanks(seen: SocialSeen, thanks: readonly ReceivedThanks[]): SocialSeen {
  const last = thanks.reduce<string | null>((max, t) => (max === null || Date.parse(t.at) > Date.parse(max) ? t.at : max), seen.thanksAt);
  return last === seen.thanksAt ? seen : { ...seen, thanksAt: last };
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function normalizeSeen(raw: unknown): SocialSeen {
  if (!isObject(raw)) return NOTHING_SEEN;
  const club = raw.club;
  return {
    thanksAt: typeof raw.thanksAt === 'string' && Number.isFinite(Date.parse(raw.thanksAt)) ? raw.thanksAt : null,
    club: isObject(club) && typeof club.number === 'string' && typeof club.made === 'number' ? { number: club.number, made: club.made } : null,
  };
}

function readAll(key: string): Record<string, unknown> {
  const raw = readJson<unknown>(key, null);
  return isObject(raw) ? raw : {};
}

export const readSeen = (userId: string): SocialSeen => normalizeSeen(readAll(SEEN_KEY)[userId]);
export const readDemo = (userId: string): unknown => readAll(DEMO_KEY)[userId] ?? null;

/** この端末に いる人（knownIds）の 分だけを 残して 書く（消えた人の しるしを ためない） */
function writeOne(key: string, userId: string, value: unknown, knownIds: readonly string[]): void {
  const all = readAll(key);
  const kept = Object.fromEntries(Object.entries(all).filter(([id]) => knownIds.includes(id)));
  writeJson(key, { ...kept, [userId]: value });
}
export const writeSeen = (userId: string, seen: SocialSeen, knownIds: readonly string[]): void => writeOne(SEEN_KEY, userId, seen, knownIds);
export const writeDemo = (userId: string, demo: unknown, knownIds: readonly string[]): void => writeOne(DEMO_KEY, userId, demo, knownIds);

/** すべて 消す（確認パネルの「はじめから」） */
export function clearSocialLocal(): void {
  removeKey(SEEN_KEY);
  removeKey(DEMO_KEY);
}

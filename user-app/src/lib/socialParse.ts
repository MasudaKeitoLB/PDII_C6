// サーバー（と 見本）の 返事を 確かめて、画面で 使う形に する。
// 決めた 項目だけを 取りだし、こわれたもの・知らない種類（あとの版で ふえたもの）は その 1件だけ 捨てる。

import { CLUB_NAMES, THANKS, type ClubName, type ThanksKind } from './socialRules.ts';

export interface SocialLook {
  hat: string | null;
  cloth: string | null;
  tool: string | null;
}

/** 相手。見えるのは これだけ（id は 自分だけに 通じる しるしで、利用者ID では ない） */
export interface SocialPerson {
  id: string;
  nickname: string;
  level: number;
  look: SocialLook;
}

/** 自分が 送った 申しこみ。とどいたか・ことわられたかは 分からない */
export interface SentRequest {
  number: string;
  sentAt: string;
}

export interface ReceivedThanks {
  kind: ThanksKind;
  at: string;
  from: SocialPerson;
}

export interface Club {
  number: string;
  name: ClubName;
  /** だれでも 入れるか */
  open: boolean;
  /** てまり 1つに いる 歩数 */
  goal: number;
  people: number;
  /** できた てまりの 数 */
  made: number;
  /** いまの てまりに 入った 歩数（1,000歩ごとに まるめたもの） */
  steps: number;
  /** 自分と、自分が 受け取らない に した人を のぞく */
  members: SocialPerson[];
  /** 会に いる、自分が 受け取らない に した人の 数 */
  hidden: number;
}

/** 入る前に 見える 会 */
export interface ClubSummary {
  number: string;
  name: ClubName;
  people: number;
  goal: number;
  hidden: number;
}

export interface SocialHome {
  number: string | null;
  accepts: boolean;
  friends: SocialPerson[];
  incoming: SocialPerson[];
  outgoing: SentRequest[];
  blocked: { id: string; nickname: string }[];
  thanks: ReceivedThanks[];
  thanksLeft: number;
  thanksClubLeft: number;
  club: Club | null;
}

type Raw = Record<string, unknown>;
const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const isCode = (v: unknown): v is string => typeof v === 'string' && /^\d{9}$/.test(v);
const isTime = (v: unknown): v is string => typeof v === 'string' && Number.isFinite(Date.parse(v));
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
const list = <T>(v: unknown, parse: (x: unknown) => T | null): T[] => (Array.isArray(v) ? v.map(parse).filter((x): x is T => x !== null) : []);

const THANKS_IDS = new Set<string>(THANKS.map((t) => t.id));
const CLUB_IDS = new Set<string>(CLUB_NAMES.map((n) => n.id));

function parsePerson(v: unknown): SocialPerson | null {
  if (!isObject(v) || typeof v.id !== 'string' || typeof v.nickname !== 'string' || v.nickname === '') return null;
  const look = isObject(v.look) ? v.look : {};
  const part = (x: unknown) => (typeof x === 'string' ? x : null);
  return { id: v.id, nickname: v.nickname, level: Math.max(1, count(v.level)), look: { hat: part(look.hat), cloth: part(look.cloth), tool: part(look.tool) } };
}

function parseClub(v: unknown): Club | null {
  if (!isObject(v) || !isCode(v.number) || !CLUB_IDS.has(v.name as string) || count(v.goal) === 0) return null;
  return {
    number: v.number,
    name: v.name as ClubName,
    open: v.open === true,
    goal: count(v.goal),
    people: Math.max(1, count(v.people)),
    made: count(v.made),
    steps: count(v.steps),
    members: list(v.members, parsePerson),
    hidden: count(v.hidden),
  };
}

export function parseClubSummary(v: unknown): ClubSummary | null {
  if (!isObject(v) || !isCode(v.number) || !CLUB_IDS.has(v.name as string) || count(v.goal) === 0) return null;
  return { number: v.number, name: v.name as ClubName, people: count(v.people), goal: count(v.goal), hidden: count(v.hidden) };
}

/** 返事の 結果（ok・limit など）。形が ちがえば null */
export function replyStatus(v: unknown): string | null {
  return isObject(v) && typeof v.status === 'string' ? v.status : null;
}

/** hoho_social_home の 返事。ok でない・形が ちがうときは null */
export function parseHome(v: unknown): SocialHome | null {
  if (!isObject(v) || v.status !== 'ok') return null;
  return {
    number: isCode(v.number) ? v.number : null,
    accepts: v.accepts !== false,
    friends: list(v.friends, parsePerson),
    incoming: list(v.incoming, parsePerson),
    outgoing: list(v.outgoing, (x) => (isObject(x) && isCode(x.number) && isTime(x.sentAt) ? { number: x.number, sentAt: x.sentAt } : null)),
    blocked: list(v.blocked, (x) => (isObject(x) && typeof x.id === 'string' && typeof x.nickname === 'string' ? { id: x.id, nickname: x.nickname } : null)),
    thanks: list(v.thanks, (x) => {
      const from = isObject(x) ? parsePerson(x.from) : null;
      return isObject(x) && from && THANKS_IDS.has(x.kind as string) && isTime(x.at) ? { kind: x.kind as ThanksKind, at: x.at, from } : null;
    }),
    thanksLeft: count(v.thanksLeft),
    thanksClubLeft: count(v.thanksClubLeft),
    club: parseClub(v.club),
  };
}

export function parseClubs(v: unknown): ClubSummary[] {
  return isObject(v) ? list(v.clubs, parseClubSummary) : [];
}

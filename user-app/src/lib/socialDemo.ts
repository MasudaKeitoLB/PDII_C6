// サーバーに つながらない 設定（と 見本の 利用者）で 使う、見本の 相手と 会。
// サーバーの RPC（hoho_social_…）と 同じ 名前・同じ 形の 返事を、端末の 中だけで 返す。
// 見本の 相手は 作りものの人で、何も 外へ 出ない。このファイルは React・保存を 知らない（node --test で そのまま 読む）。

import { CLUB_GOALS, CLUB_NAMES, SOCIAL_RULES, THANKS, codeFrom, codeOk, type ClubName, type ThanksKind } from './socialRules.ts';
import type { SocialLook, SocialPerson } from './socialParse.ts';

export interface DemoState {
  v: 1;
  number: string | null;
  accepts: boolean;
  friends: string[];
  incoming: string[];
  outgoing: { number: string; sentAt: string }[];
  blocked: string[];
  thanks: { kind: ThanksKind; at: string; from: string }[];
  /** その日に 送った数（person は 相手ごと） */
  sent: { day: string; all: number; club: number; person: Record<string, number>; requests: number };
  club: { number: string; name: ClubName; goal: number; open: boolean; people: string[]; base: number; since: number } | null;
  /** 番号を 作った回数・作った会の 数（ちがう番号に するため） */
  serial: number;
}

export interface DemoContext {
  at: Date;
  /** 本人が これまでに 歩いた 歩数（会に 入ったあとの 分を 数えるため） */
  totalSteps: number;
}

export type DemoArgs = Record<string, unknown>;

const LOOK: SocialLook = { hat: null, cloth: null, tool: null };
const who = (id: string, nickname: string, level: number, look: Partial<SocialLook> = {}): SocialPerson => ({ id: `demo-${id}`, nickname, level, look: { ...LOOK, ...look } });

export const DEMO_PEOPLE: readonly SocialPerson[] = [
  who('fumie', 'ふみえ', 14, { cloth: 'cloth-kon' }),
  who('masao', 'まさお', 9, { hat: 'hat-sakura' }),
  who('kiyoshi', 'きよし', 21, { tool: 'tool-temari' }),
  who('tomiko', 'とみこ', 6),
  who('yoshie', 'よしえ', 11, { hat: 'hat-sakura' }),
  who('harue', 'はるえ', 8),
  who('shigeru', 'しげる', 17),
  who('chiyoko', 'ちよこ', 5, { cloth: 'cloth-kon' }),
  who('takeshi', 'たけし', 12),
  who('mitsuko', 'みつこ', 10),
  who('nobuo', 'のぶお', 7),
  who('kazuko', 'かずこ', 15),
  who('isamu', 'いさむ', 4),
];
const personOf = (id: string) => DEMO_PEOPLE.find((p) => p.id === id) ?? null;

/** 番号を 入れる 画面で ためせる、見本の人（よしえ）の 番号 */
export const DEMO_FRIEND = { id: 'demo-yoshie', number: codeFrom('20461137', 'friend') };

export const DEMO_CLUBS: readonly { number: string; name: ClubName; goal: number; people: string[]; base: number }[] = [
  // あと 2,200歩で てまりが 1つ できる（確認パネルの「2,345歩 歩く」で お祝いの 画面が 見られる）
  { number: codeFrom('30518264', 'club'), name: 'sakura', goal: 50_000, people: ['demo-harue', 'demo-shigeru'], base: 47_800 },
  { number: codeFrom('30518265', 'club'), name: 'wakaba', goal: 150_000, people: ['demo-chiyoko', 'demo-takeshi', 'demo-mitsuko', 'demo-nobuo', 'demo-kazuko', 'demo-isamu'], base: 96_000 },
];

export function newDemo(): DemoState {
  return {
    v: 1,
    number: null,
    accepts: true,
    friends: [],
    incoming: [],
    outgoing: [],
    blocked: [],
    thanks: [],
    sent: { day: '', all: 0, club: 0, person: {}, requests: 0 },
    club: null,
    serial: 0,
  };
}

/** 保存した 見本を 読む。形が ちがえば はじめから */
export function normalizeDemo(raw: unknown): DemoState {
  const d = raw as DemoState | null;
  if (typeof d !== 'object' || d === null || d.v !== 1) return newDemo();
  const arrays = [d.friends, d.incoming, d.outgoing, d.blocked, d.thanks];
  if (!arrays.every(Array.isArray) || typeof d.sent !== 'object' || d.sent === null || typeof d.sent.person !== 'object') return newDemo();
  if (d.club !== null && (typeof d.club !== 'object' || !Array.isArray(d.club.people))) return newDemo();
  return d;
}

const dayOf = (at: Date) => `${at.getFullYear()}-${at.getMonth() + 1}-${at.getDate()}`;
const without = (ids: string[], id: string) => ids.filter((x) => x !== id);
const minutesAgo = (at: Date, n: number) => new Date(at.getTime() - n * 60_000).toISOString();

/** 見本の人が 承知するまでの 時間 */
const ACCEPT_MS = 3000;

function homeOf(d: DemoState, ctx: DemoContext) {
  const people = (ids: string[]) => ids.map(personOf).filter((p): p is SocialPerson => p !== null);
  const club = d.club;
  // 見本では 3人 そろった会に、本人が 入ったあとに 歩いた分を すぐ 足す（本物は つぎの日に まとめて 足す）
  const total = club && club.people.length + 1 >= SOCIAL_RULES.clubPeopleMin ? club.base + Math.max(0, ctx.totalSteps - club.since) : 0;
  const { clubRoundSteps } = SOCIAL_RULES;
  return {
    status: 'ok',
    number: d.number,
    accepts: d.accepts,
    friends: people(d.friends),
    incoming: people(d.incoming),
    outgoing: d.outgoing,
    blocked: people(d.blocked).map(({ id, nickname }) => ({ id, nickname })),
    thanks: d.thanks.filter((t) => !d.blocked.includes(t.from)).map((t) => ({ kind: t.kind, at: t.at, from: personOf(t.from) })),
    thanksLeft: SOCIAL_RULES.thanksPerDay - d.sent.all,
    thanksClubLeft: SOCIAL_RULES.thanksClubPerDay - d.sent.club,
    club: club && {
      number: club.number,
      name: club.name,
      open: club.open,
      goal: club.goal,
      people: club.people.length + 1,
      made: Math.floor(total / club.goal),
      steps: Math.floor((total % club.goal) / clubRoundSteps) * clubRoundSteps,
      members: people(club.people.filter((id) => !d.blocked.includes(id))),
      hidden: club.people.filter((id) => d.blocked.includes(id)).length,
    },
  };
}

/** 見本の 返事と、つぎの 状態。知らない 名前は invalid */
export function demoCall(before: DemoState, name: string, args: DemoArgs, ctx: DemoContext): { state: DemoState; reply: Record<string, unknown> } {
  const day = dayOf(ctx.at);
  const d = JSON.parse(JSON.stringify(before)) as DemoState;
  if (d.sent.day !== day) d.sent = { day, all: 0, club: 0, person: {}, requests: 0 };
  const done = (reply: Record<string, unknown>) => ({ state: d, reply });
  const status = (s: string) => ({ state: before, reply: { status: s } });
  const person = typeof args.p_person === 'string' ? personOf(args.p_person) : null;
  const number = typeof args.p_number === 'string' ? args.p_number : '';
  const kind = THANKS.find((t) => t.id === args.p_kind)?.id;
  const summary = (c: { number: string; name: ClubName; goal: number; people: string[] }) => ({ number: c.number, name: c.name, goal: c.goal, people: c.people.length, hidden: c.people.filter((id) => d.blocked.includes(id)).length });

  switch (name) {
    case 'home': {
      // 見本の人は、少し たつと 承知する
      const accepted = d.outgoing.find((o) => o.number === DEMO_FRIEND.number && ctx.at.getTime() - Date.parse(o.sentAt) >= ACCEPT_MS);
      if (accepted && !d.blocked.includes(DEMO_FRIEND.id)) {
        d.outgoing = d.outgoing.filter((o) => o !== accepted);
        if (!d.friends.includes(DEMO_FRIEND.id)) d.friends.push(DEMO_FRIEND.id);
      }
      return done(homeOf(d, ctx));
    }
    case 'number': {
      if (args.p_action === 'open' || args.p_action === 'close') d.accepts = args.p_action === 'open';
      else if (args.p_action === 'renew' || (args.p_action === 'create' && d.number === null)) {
        if (d.serial === 0) {
          // はじめて 番号を 作ったときに、見本の ともだちと 申しこみを 入れる
          d.friends = ['demo-fumie', 'demo-masao', 'demo-kiyoshi'];
          d.incoming = ['demo-tomiko'];
          d.thanks = [
            { kind: 'otsukare', at: minutesAgo(ctx.at, 50), from: 'demo-fumie' },
            { kind: 'yukkuri', at: minutesAgo(ctx.at, 60 * 26), from: 'demo-kiyoshi' },
          ];
        }
        d.serial += 1;
        d.number = codeFrom(String(70_214_300 + ((d.serial * 7919) % 90_000)).padStart(8, '0'), 'friend');
      }
      return done({ status: 'ok', number: d.number, accepts: d.accepts });
    }
    case 'request': {
      if (d.number === null) return status('setup');
      if (!codeOk(number, 'friend')) return status('invalid');
      if (number === d.number) return status('self');
      if (d.sent.requests >= SOCIAL_RULES.requestsPerDay) return status('limit');
      d.sent.requests += 1;
      if (number === DEMO_FRIEND.number) {
        if (d.blocked.includes(DEMO_FRIEND.id)) return status('blocked');
        if (d.friends.includes(DEMO_FRIEND.id)) return done({ status: 'friend' });
      }
      d.outgoing = [{ number, sentAt: ctx.at.toISOString() }, ...d.outgoing.filter((o) => o.number !== number)];
      return done({ status: 'ok' });
    }
    case 'answer':
      if (!person || !d.incoming.includes(person.id)) return status('gone');
      d.incoming = without(d.incoming, person.id);
      if (args.p_accept === true) d.friends.push(person.id);
      return done({ status: 'ok' });
    case 'remove':
      if (person) d.friends = without(d.friends, person.id);
      return done({ status: 'ok' });
    case 'block':
      if (!person) return status('gone');
      d.friends = without(d.friends, person.id);
      d.incoming = without(d.incoming, person.id);
      d.blocked = [person.id, ...without(d.blocked, person.id)];
      return done({ status: 'ok', reported: typeof args.p_reason === 'string' });
    case 'unblock':
      if (person) d.blocked = without(d.blocked, person.id);
      return done({ status: 'ok' });
    case 'thank':
      if (!kind) return status('invalid');
      if (!person || d.blocked.includes(person.id) || !(d.friends.includes(person.id) || d.club?.people.includes(person.id))) return status('gone');
      if (d.sent.all >= SOCIAL_RULES.thanksPerDay) return status('limit');
      if ((d.sent.person[person.id] ?? 0) >= SOCIAL_RULES.thanksPerPerson) return status('limit_person');
      d.sent.all += 1;
      d.sent.person[person.id] = (d.sent.person[person.id] ?? 0) + 1;
      return done({ status: 'ok', left: SOCIAL_RULES.thanksPerDay - d.sent.all });
    case 'thank_club':
      if (!kind) return status('invalid');
      if (!d.club || d.club.people.length === 0) return status('gone');
      if (d.sent.all >= SOCIAL_RULES.thanksPerDay || d.sent.club >= SOCIAL_RULES.thanksClubPerDay) return status('limit');
      d.sent.all += 1;
      d.sent.club += 1;
      return done({ status: 'ok', left: SOCIAL_RULES.thanksPerDay - d.sent.all });
    case 'clubs':
      return done({ status: 'ok', clubs: DEMO_CLUBS.map(summary) });
    case 'club_find': {
      if (!codeOk(number, 'club')) return status('invalid');
      const found = DEMO_CLUBS.find((c) => c.number === number);
      return found ? done({ status: 'ok', club: summary(found) }) : status('none');
    }
    case 'club_create': {
      const club = CLUB_NAMES.find((n) => n.id === args.p_name);
      const goal = CLUB_GOALS.find((g) => g.steps === args.p_goal);
      if (!club || !goal || typeof args.p_open !== 'boolean') return status('invalid');
      if (d.club) return status('already');
      d.serial += 1;
      d.club = { number: codeFrom(String(40_600_000 + d.serial * 131), 'club'), name: club.id, goal: goal.steps, open: args.p_open, people: [], base: 0, since: ctx.totalSteps };
      return done({ status: 'ok' });
    }
    case 'club_join': {
      if (!codeOk(number, 'club')) return status('invalid');
      if (d.club) return status('already');
      const found = DEMO_CLUBS.find((c) => c.number === number);
      if (!found) return status('none');
      d.club = { number: found.number, name: found.name, goal: found.goal, open: true, people: [...found.people], base: found.base, since: ctx.totalSteps };
      return done({ status: 'ok' });
    }
    case 'club_leave':
      d.club = null;
      return done({ status: 'ok' });
    default:
      return status('invalid');
  }
}

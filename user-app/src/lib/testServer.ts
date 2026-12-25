// テストの 道具：サーバー（supabase/migrations の SQL）と 同じ 決まりで 動く、メモリの中の にせサーバー（アプリからは 読みこまない）。
// 本物の SQL は supabase/tests で 試す。ここは 端末の 動きを たくさん 速く 試すための もの。決まりを 変えたら 両方 直す

import type { Args, TestServer } from './testDevices.ts';

const DAY = 86_400_000;
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
const nameKey = (name: string) => name.normalize('NFKC').replace(/\s+/g, '');
const iso = (ms: number) => new Date(ms).toISOString();

export interface Person {
  id: string;
  profile: Args;
  registeredAt: number;
  createdNo: number;
  createdAt: number;
  profileChangedAt: number;
  goalChangedAt: number | null;
  facilityId: string | null;
  careManagerId: string | null;
  shares: Record<string, { agreed: boolean; changedAt: number }>;
  game: Args | null;
  /** 端末 → 日付 → 歩数 */
  steps: Record<string, Record<string, number>>;
  receivedAt: number;
}

export class ModelServer implements TestServer {
  people = new Map<string, Person>();
  tokens = new Map<string, { user: string; device: string }>();
  /** 前の版の サーバー：hoho_pull_user が 返す 項目が 少ない */
  old = false;
  /** 受けとらなかった 変更 */
  skipped: Args[] = [];
  private clock: () => number;

  constructor(clock: () => number) {
    this.clock = clock;
  }

  rpc(name: string, a: Args): unknown {
    const now = this.clock();
    switch (name) {
      case 'hoho_register_user':
        return this.register(a, now);
      case 'hoho_login_user': {
        const person = [...this.people.values()]
          .filter((p) => nameKey(p.profile.name) === nameKey(a.p_name) && p.profile.birthday === a.p_birthday && (p.profile.letter === null || p.profile.letter === a.p_letter))
          .sort((x, y) => x.createdNo - y.createdNo)[0];
        if (!person) return { status: 'no' };
        this.tokens.set(a.p_token, { user: person.id, device: a.p_device_id });
        return { status: 'ok', user: this.payload(person, a.p_device_id) };
      }
      case 'hoho_pull_user': {
        const owner = this.tokens.get(a.p_token);
        if (!owner) return { status: 'invalid_token' };
        const person = this.people.get(owner.user)!;
        const user = this.payload(person, owner.device);
        return this.old ? { status: 'ok', user } : { status: 'ok', user, stepsTotal: this.total(person.id), now: iso(now), hasOlder: this.hasOlder(person, now) };
      }
      case 'hoho_pull_goal': {
        const owner = this.tokens.get(a.p_token);
        if (!owner) return { status: 'invalid_token' };
        const p = this.people.get(owner.user)!;
        return { status: 'ok', dailyGoalSteps: p.profile.dailyGoalSteps, goalChangedAt: p.goalChangedAt === null ? null : iso(p.goalChangedAt) };
      }
      case 'hoho_push_changes':
        return this.push(a, now);
      case 'hoho_revoke_token':
        this.tokens.delete(a.p_token);
        return { status: 'ok' };
    }
    return undefined;
  }

  /** hoho.has_older_self（20261225110000） */
  private hasOlder(me: Person, now: number): boolean {
    const same = [...this.people.values()].filter((p) => nameKey(p.profile.name) === nameKey(me.profile.name));
    if (same.filter((p) => p.createdAt > now - DAY).length > 5) return false;
    return same.some((p) => p.createdNo < me.createdNo && p.profile.birthday === me.profile.birthday && (p.profile.letter === null || p.profile.letter === me.profile.letter));
  }

  total(id: string): number {
    return Object.values(this.people.get(id)!.steps).reduce((sum, days) => sum + Object.values(days).reduce((x, y) => x + y, 0), 0);
  }

  days(id: string): Record<string, number> {
    const out: Record<string, number> = {};
    for (const days of Object.values(this.people.get(id)!.steps)) for (const [d, n] of Object.entries(days)) out[d] = (out[d] ?? 0) + n;
    return out;
  }

  private register(a: Args, now: number) {
    const known = this.people.get(a.p_user_id);
    if (known) return this.tokens.get(a.p_token)?.user === known.id ? { status: 'ok', received_at: iso(known.receivedAt) } : { status: 'already_exists' };
    const { facilityId, careManagerId, ...profile } = a.p_profile as Args;
    const registeredAt = Math.max(Math.min(Date.parse(a.p_registered_at), now), now - 400 * DAY);
    const person: Person = {
      id: a.p_user_id,
      profile,
      registeredAt,
      createdNo: this.people.size,
      createdAt: now,
      profileChangedAt: registeredAt,
      goalChangedAt: null,
      facilityId,
      careManagerId,
      shares: Object.fromEntries(Object.entries(a.p_shares as Record<string, Args>).map(([k, s]) => [k, { agreed: s.agreed, changedAt: Math.min(Date.parse(s.changedAt), now) }])),
      game: null,
      steps: {},
      receivedAt: now,
    };
    this.applyGame(person, a.p_game);
    this.people.set(person.id, person);
    this.tokens.set(a.p_token, { user: person.id, device: a.p_device_id });
    return { status: 'ok', received_at: iso(now) };
  }

  private applyGame(p: Person, g: Args | null) {
    if (!g) return;
    const seen: Args = { ...p.game?.seen };
    for (const [k, n] of Object.entries(g.seen as Record<string, number>)) seen[k] = Math.max(seen[k] ?? 0, n);
    const ahead = !p.game || g.totalSteps > p.game.totalSteps || (g.totalSteps === p.game.totalSteps && g.lap > p.game.lap);
    p.game = ahead ? { ...g, seen } : { ...p.game, seen };
  }

  /** hoho.changed_time（20261225160000） */
  private changedTime(c: Args, now: number, registered: number, careful = false): number {
    const at = Date.parse(c.changedAt);
    if (Number.isNaN(at)) throw new Error('no time');
    if (c.after) {
      const after = Date.parse(c.after);
      return Math.min(careful && at > now + 300_000 ? after : Math.max(at, after), now);
    }
    if (!careful && (at < now - 7 * DAY || at < registered)) return now;
    return Math.min(at, now);
  }

  private push(a: Args, now: number) {
    const owner = this.tokens.get(a.p_token);
    if (!owner) return { status: 'invalid_token' };
    const p = this.people.get(owner.user)!;
    const skippedIndexes: number[] = [];
    (a.p_changes as Args[]).forEach((c, i) => {
      try {
        this.apply(p, owner.device, c, now);
      } catch {
        skippedIndexes.push(i);
        this.skipped.push(c);
      }
    });
    p.receivedAt = now;
    const types = skippedIndexes.map((i) => a.p_changes[i].type ?? null);
    return { status: 'ok', received_at: iso(now), skipped: skippedIndexes.length, skippedIndexes, skippedTypes: types };
  }

  private apply(p: Person, device: string, c: Args, now: number) {
    if (c.type === 'day') {
      const first = jstDay(c.joined === true ? Math.min(p.registeredAt - DAY, now - 400 * DAY) : p.registeredAt - DAY);
      if (c.date < first || c.date > jstDay(now + DAY) || !(c.steps >= 0 && c.steps <= 100_000)) throw new Error('bad day');
      const days = (p.steps[device] ??= {});
      days[c.date] = Math.max(days[c.date] ?? 0, c.steps);
    } else if (c.type === 'game') {
      this.applyGame(p, c.game);
    } else if (c.type === 'profile') {
      const at = this.changedTime(c, now, p.registeredAt);
      if (c.profile.nickname.length > 20) throw new Error('bad profile');
      if (p.profileChangedAt <= at || p.profileChangedAt > now) {
        Object.assign(p.profile, c.profile);
        p.profileChangedAt = at;
      }
    } else if (c.type === 'goal') {
      const at = this.changedTime(c, now, p.registeredAt);
      if (!(c.dailyGoalSteps >= 100 && c.dailyGoalSteps <= 100_000)) throw new Error('bad goal');
      if (p.goalChangedAt === null || p.goalChangedAt <= at || p.goalChangedAt > now) {
        p.profile.dailyGoalSteps = c.dailyGoalSteps;
        p.goalChangedAt = at;
      }
    } else if (c.type === 'share') {
      const at = this.changedTime(c, now, p.registeredAt, c.agreed);
      const cur = p.shares[c.target];
      const same = cur?.changedAt === at && (!c.agreed || Date.parse(c.after) === at);
      if (!cur || cur.changedAt < at || cur.changedAt > now || same) p.shares[c.target] = { agreed: c.agreed, changedAt: at };
    } else throw new Error('unknown');
  }

  private payload(p: Person, device: string) {
    const all = this.days(p.id);
    return {
      userId: p.id,
      registeredAt: iso(p.registeredAt),
      profile: { ...p.profile },
      ...(!this.old && {
        profileChangedAt: iso(p.profileChangedAt),
        goalChangedAt: p.goalChangedAt === null ? null : iso(p.goalChangedAt),
        facilityName: 'てまりフィットネス',
        careManagerName: p.careManagerId === null ? null : '佐藤 恵子',
        dayGoals: {},
      }),
      facilityId: p.facilityId,
      careManagerId: p.careManagerId,
      shares: Object.fromEntries(Object.entries(p.shares).map(([k, s]) => [k, { agreed: s.agreed, changedAt: iso(s.changedAt) }])),
      game: p.game,
      days: Object.keys(all).sort().map((date) => ({ date, mine: p.steps[device]?.[date] ?? 0, total: all[date] })),
      lastReceivedAt: iso(p.receivedAt),
    };
  }
}

// 管理者画面の 数字が、サーバーのモードと ブラウザの中だけの モードで 同じになることの テスト（監査指摘 M-03・M-09）。
// 見られる人の決まり・並べかえなど、前からの 決まりの テストは admin.test.ts に ある

import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { ageAndCare, dayRecords, stepsToGoal, summarize } from './admin.ts';
import { parseAdminDetailReply, parseAdminListReply } from './adminServer.ts';
import { addDays, ageOn, dayKey } from './dates.ts';
import { caloriesKcal, distanceKm, formatKcal, formatKm } from './health.ts';
import { buildSampleUsers } from './sampleData.ts';
import type { AppUser } from './types.ts';

const NOW = new Date(2026, 11, 25, 11, 0);

/** 本物の サーバー（20261225170000 の SQL）が 返す形。丸めかたは supabase/tests/admin-minimization.test.mjs で SQL と くらべてある */
function serverReply(user: AppUser, now: Date, dayGoals?: Record<string, number>) {
  const km = (steps: number) => Number(formatKm(distanceKm(steps, user.heightCm)));
  const kcal = (steps: number) => Math.round(caloriesKcal(steps, user.weightKg));
  const steps = user.days[dayKey(now)] ?? 0;
  const { id, name, kana, careLevel, dailyGoalSteps, facilityId, careManagerId, lastSyncAt, registeredAt, days } = user;
  return {
    status: 'ok',
    fetchedAt: now.toISOString(),
    today: dayKey(now),
    user: {
      id, name, kana, careLevel, dailyGoalSteps, facilityId, careManagerId, careManagerName: null, lastSyncAt, registeredAt, days,
      age: ageOn(user.birthday, now),
      todaySteps: steps,
      todayDistanceKm: km(steps),
      todayKcal: kcal(steps),
      dailyMetrics: Object.fromEntries(Object.entries(days).map(([key, n]) => [key, { steps: n, distanceKm: km(n), kcal: kcal(n) }])),
      dayGoals,
    },
  };
}
const detail = (user: AppUser, now: Date, dayGoals?: Record<string, number>) => {
  const parsed = parseAdminDetailReply(JSON.parse(JSON.stringify(serverReply(user, now, dayGoals))));
  assert.ok(parsed);
  return { user: parsed.user, summary: summarize(parsed.user, parsed.fetchedAt, parsed.today) };
};

const TZ = process.env.TZ;
afterEach(() => {
  if (TZ === undefined) delete process.env.TZ;
  else process.env.TZ = TZ;
});

test('サンプルの 12人すべてで、年齢・歩数・差・割合・距離・カロリー・30日分の 表が 前と 同じ', () => {
  for (const user of buildSampleUsers(NOW)) {
    const local = summarize(user, NOW);
    const server = detail(user, NOW);
    const shown = (s: typeof local) => [
      ageAndCare(s), s.todaySteps, s.goal, s.ratio, s.diffFromLastWeek, s.notReceivedToday, s.lastSyncAt?.getTime(), s.today.getTime(), formatKm(s.distanceKm), formatKcal(s.kcal),
    ];
    assert.deepEqual(shown(server.summary), shown(local), user.name);
    const table = (u: Parameters<typeof dayRecords>[0], s: typeof local) =>
      dayRecords(u, s.today, 30).map((d) => [dayKey(d.date), d.steps, formatKm(d.distanceKm), formatKcal(d.kcal), stepsToGoal(d, s)]);
    assert.deepEqual(table(server.user, server.summary), table(user, local), user.name);
  }
});

test('Figma の 数字：山田 花子さんは 3,210歩・+420・1.8km・100kcal・64%。1か月の 平均 4,202歩・70.6km・3,908kcal', () => {
  const hanako = buildSampleUsers(NOW).find((u) => u.name === '山田 花子');
  assert.ok(hanako);
  const { user, summary } = detail(hanako, NOW);
  assert.deepEqual([summary.todaySteps, summary.diffFromLastWeek, formatKm(summary.distanceKm), formatKcal(summary.kcal), summary.ratio], [3210, 420, '1.8', '100', 64]);
  const month = dayRecords(hanako, summary.today, 30);
  const total = month.reduce((sum, d) => sum + d.steps, 0);
  assert.equal(Math.round(total / 30), 4202);
  assert.equal(formatKm(month.reduce((sum, d) => sum + d.distanceKm, 0)), '70.6');
  assert.equal(formatKcal(month.reduce((sum, d) => sum + d.kcal, 0)), '3,908');
  assert.equal(dayRecords(user, summary.today, 30).reduce((sum, d) => sum + d.steps, 0), total);
});

test('パソコンの 時間帯が ちがっても、サーバーの「今日」で 歩数・差・届いたかを 数える', () => {
  const base = { id: 'u1', name: '山田 花子', age: 79, dailyGoalSteps: 5000, todaySteps: 3210, todayDistanceKm: 1.8, todayKcal: 100, days: { '2026-12-25': 3210, '2026-12-18': 2790 } };
  // 日本の 12月25日 8:30（UTC では まだ 24日）。0:10 に 届いている
  const reply = { status: 'ok', fetchedAt: '2026-12-24T23:30:00.000Z', today: '2026-12-25', users: [{ ...base, lastSyncAt: '2026-12-24T15:10:00.000Z' }, { ...base, id: 'u2', lastSyncAt: '2026-12-24T14:50:00.000Z' }] };
  for (const zone of ['Asia/Tokyo', 'UTC', 'America/Los_Angeles', 'Pacific/Kiritimati']) {
    process.env.TZ = zone;
    const list = parseAdminListReply(reply);
    assert.ok(list);
    const [received, late] = list.users.map((u) => summarize(u, list.fetchedAt, list.today));
    assert.deepEqual([received.todaySteps, received.diffFromLastWeek, received.notReceivedToday, formatKm(received.distanceKm), dayKey(received.today)], [3210, 420, false, '1.8', '2026-12-25'], zone);
    assert.deepEqual([late.notReceivedToday, late.diffFromLastWeek], [true, null], zone);
    assert.equal(dayKey(dayRecords(received.user, received.today, 7)[6].date), '2026-12-25', zone);
  }
  // 時間帯を かえても 試せている ことの 確かめ
  process.env.TZ = 'UTC';
  assert.equal(new Date('2026-12-24T23:30:00.000Z').getDate(), 24);
});

test('目標を 上げても、過ぎた日の「達成」は 残る。今日は いまの目標と くらべる（M-09・N-11）', () => {
  const [sample] = buildSampleUsers(NOW);
  const key = (n: number) => dayKey(addDays(NOW, -n));
  const user: AppUser = { ...sample, dailyGoalSteps: 5000, days: { [key(2)]: 2000, [key(1)]: 3500, [key(0)]: 3500 } };
  const dayGoals = { [key(3)]: 3000, [key(2)]: 3000, [key(1)]: 3000, [key(0)]: 3000 };
  const left = (u: Parameters<typeof dayRecords>[0], s: ReturnType<typeof summarize>) => dayRecords(u, s.today, 4).map((d) => stepsToGoal(d, s));
  const server = detail(user, NOW, dayGoals);
  assert.deepEqual(left(server.user, server.summary), [3000, 1000, 0, 1500]);
  // ブラウザの中だけの モードでも、残っている 目標（AppUser.dayGoals）を 使う
  assert.deepEqual(left(Object.assign({}, user, { dayGoals }), summarize(user, NOW)), [3000, 1000, 0, 1500]);
  // 目標が 残っていない日は いまの目標
  assert.deepEqual(left(user, summarize(user, NOW)), [5000, 3000, 1500, 1500]);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isAdminEntryCode,
  japanDayKey,
  parseAdminAccount,
  parseAdminDetailReply,
  parseAdminListReply,
  parseAdminUser,
} from './adminServer.ts';

test('isAdminEntryCode：入口コード 1507（全角・空白入りも一致し、一般名は一致しない）', () => {
  assert.equal(isAdminEntryCode('1507'), true);
  assert.equal(isAdminEntryCode('１５０７'), true);
  assert.equal(isAdminEntryCode(' 15　07 '), true);
  assert.equal(isAdminEntryCode('山田 花子'), false);
  assert.equal(isAdminEntryCode('1508'), false);
  assert.equal(isAdminEntryCode(''), false);
});

test('parseAdminAccount：正常なアカウント情報を読み取り、不正な形を拒否する', () => {
  const staff = parseAdminAccount({
    id: 'temari-tamura01',
    name: '田村 美咲',
    role: 'staff',
    organization: 'てまりフィットネス 〇〇店',
    facilityId: 'temari-01',
  });
  assert.deepEqual(staff, {
    id: 'temari-tamura01',
    name: '田村 美咲',
    role: 'staff',
    organization: 'てまりフィットネス 〇〇店',
    facilityId: 'temari-01',
  });

  assert.equal(parseAdminAccount({ id: 'u', name: '中野 誠', role: 'operator', organization: '歩歩の 運営', facilityId: '-' })?.role, 'operator');
  assert.equal(parseAdminAccount({ id: 'x', name: 'A', role: 'unknown', organization: 'O', facilityId: 'F' }), null);
  assert.equal(parseAdminAccount({ id: '', name: 'A', role: 'staff', organization: 'O', facilityId: 'F' }), null);
  assert.equal(parseAdminAccount(null), null);
});

const TODAY = '2026-12-11';
/** 本物の サーバー（20261225170000 の SQL）と 同じ形の 利用者 */
const reply = (over: Record<string, unknown> = {}) => ({
  id: '00000000-0000-4000-a000-000000000001',
  name: '山田 花子',
  kana: 'やまだ はなこ',
  age: 79,
  careLevel: '要支援1',
  dailyGoalSteps: 5000,
  facilityId: 'temari-01',
  careManagerId: 'cm-sato-0412',
  careManagerName: '佐藤 恵子',
  lastSyncAt: '2026-12-11T01:32:00.000Z',
  registeredAt: '2026-12-01T00:00:00.000Z',
  todaySteps: 3210,
  todayDistanceKm: 1.8,
  todayKcal: 100,
  days: { '2026-12-11': 3210, '2026-12-04': 2790 },
  ...over,
});

test('parseAdminUser：生年月日・性別・身長・体重が なくても 読め、来ても 受けとらない（M-03）', () => {
  const user = parseAdminUser(reply({ birthday: '1947-05-03', gender: 'female', heightCm: 152, weightKg: 50, letter: 'H' }), TODAY);
  assert.deepEqual(user, {
    id: '00000000-0000-4000-a000-000000000001',
    name: '山田 花子',
    kana: 'やまだ はなこ',
    nickname: '山田 花子',
    age: 79,
    careLevel: '要支援1',
    dailyGoalSteps: 5000,
    facilityId: 'temari-01',
    careManagerId: 'cm-sato-0412',
    careManagerName: '佐藤 恵子',
    days: { '2026-12-11': 3210, '2026-12-04': 2790 },
    metrics: { '2026-12-11': { distanceKm: 1.8, kcal: 100 } },
    dayGoals: {},
    lastSyncAt: '2026-12-11T01:32:00.000Z',
    registeredAt: '2026-12-01T00:00:00.000Z',
  });
});

test('parseAdminUser：空の値は null に そろえ、形の おかしい 日ごとの記録だけを 捨てる', () => {
  const user = parseAdminUser(
    reply({
      kana: ' ',
      careLevel: null,
      careManagerId: '',
      careManagerName: null,
      lastSyncAt: 'いつか',
      days: { '2026-12-11': 3210.9, bad_key: 999, '2026-12-10': -5, '2026-12-09': '100' },
      dailyMetrics: { '2026-12-11': { steps: 3210, distanceKm: 1.8, kcal: 100 }, '2026-12-10': { distanceKm: 'x', kcal: 1 }, '2026-12-09': null, bad: { distanceKm: 1, kcal: 1 } },
      dayGoals: { '2026-12-11': 5000, '2026-12-10': null },
    }),
    TODAY,
  );
  assert.ok(user);
  assert.deepEqual([user.kana, user.careLevel, user.careManagerId, user.careManagerName, user.lastSyncAt], [null, null, null, null, null]);
  assert.deepEqual(user.days, { '2026-12-11': 3210 });
  assert.deepEqual(user.metrics, { '2026-12-11': { distanceKm: 1.8, kcal: 100 } });
  assert.deepEqual(user.dayGoals, { '2026-12-11': 5000 });
});

test('parseAdminUser：なくては ならない項目が 欠けていれば null', () => {
  for (const over of [{ id: '' }, { name: '' }, { age: undefined }, { age: null }, { age: -1 }, { dailyGoalSteps: 0 }, { dailyGoalSteps: '5000' }]) {
    assert.equal(parseAdminUser(reply(over), TODAY), null, JSON.stringify(over));
  }
  assert.equal(parseAdminUser(null, TODAY), null);
});

test('parseAdminListReply：読めない人だけを のぞき、サーバーの「今日」を 読む', () => {
  const list = parseAdminListReply({ status: 'ok', fetchedAt: '2026-12-11T07:00:00.000Z', today: TODAY, users: [reply({ lastSyncAt: null }), { id: '', name: '壊れた行' }] });
  assert.ok(list);
  assert.equal(list.fetchedAt.toISOString(), '2026-12-11T07:00:00.000Z');
  assert.equal(list.today, TODAY);
  assert.deepEqual(list.users.map((u) => [u.name, u.lastSyncAt]), [['山田 花子', null]]);
  assert.deepEqual(parseAdminListReply({ status: 'ok', fetchedAt: '2026-12-11T07:00:00.000Z', today: TODAY, users: [] })?.users, []);
  assert.equal(parseAdminListReply({ status: 'invalid_token', fetchedAt: '2026-12-11T07:00:00.000Z', users: [] }), null);
  assert.equal(parseAdminListReply({ status: 'ok', users: [] }), null);
});

test('parseAdminListReply：ひとりも 読めない（サーバーが 前の版）ときは「だれもいない」に しない', () => {
  const { age: _, ...old } = reply();
  assert.equal(parseAdminListReply({ status: 'ok', fetchedAt: '2026-12-11T07:00:00.000Z', users: [old] }), null);
});

test('today が 返ってこないときは、受け取った時刻の 日本の日付', () => {
  const at = (fetchedAt: string) => parseAdminListReply({ status: 'ok', fetchedAt, users: [] })?.today;
  assert.equal(at('2026-12-10T14:59:59.000Z'), '2026-12-10');
  assert.equal(at('2026-12-10T15:00:00.000Z'), '2026-12-11');
  assert.equal(japanDayKey(new Date('2026-12-31T15:00:00.000Z')), '2027-01-01');
});

test('parseAdminDetailReply：日ごとの 距離・カロリー・目標を 読む。見られない人は null', () => {
  const detail = parseAdminDetailReply({
    status: 'ok',
    fetchedAt: '2026-12-11T07:05:00.000Z',
    today: TODAY,
    user: reply({
      dailyMetrics: { '2026-12-11': { steps: 3210, distanceKm: 1.8, kcal: 100 }, '2026-12-04': { steps: 2790, distanceKm: 1.6, kcal: 86 } },
      dayGoals: { '2026-12-11': 5000, '2026-12-04': 2500 },
    }),
  });
  assert.ok(detail);
  assert.equal(detail.today, TODAY);
  assert.deepEqual(detail.user.metrics['2026-12-04'], { distanceKm: 1.6, kcal: 86 });
  assert.equal(detail.user.dayGoals['2026-12-04'], 2500);
  assert.equal(parseAdminDetailReply({ status: 'forbidden' }), null);
  assert.equal(parseAdminDetailReply({ status: 'ok', fetchedAt: '2026-12-11T07:05:00.000Z', user: null }), null);
});

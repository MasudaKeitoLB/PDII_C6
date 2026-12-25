import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newGame, walk } from './game.ts';
import { upsertItem, type ChangeBody } from './outbox.ts';
import { isChangeBody, isOutboxItem, isRegisterPayload } from './syncGuards.ts';
import { toRegisterPayload, toWireGame, toWireProfilePatch } from './syncMerge.ts';
import type { AppUser } from './types.ts';

const AT = '2026-12-04T00:00:00.000Z';
const share = { agreed: true, changedAt: AT };
const user: AppUser = {
  id: 'a0000000-0000-4000-8000-000000000001',
  name: '山田 花子',
  birthday: { year: 1947, month: 5, day: 3 },
  letter: null,
  nickname: 'はなこ',
  gender: 'unanswered',
  heightCm: 152.5,
  weightKg: 50,
  dailyGoalSteps: 5000,
  kana: null,
  careLevel: null,
  facilityId: 'f1',
  careManagerId: null,
  shares: { facility: share, careManager: share },
  textSize: 'xlarge',
  days: {},
  lastSyncAt: null,
  game: walk(newGame(7), 3000),
  registeredAt: AT,
  sample: false,
};
/** 端末に 書いて 読みなおした 形にする */
const saved = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const BODIES: ChangeBody[] = [
  { type: 'day', date: '2026-12-04', steps: 0, at: AT },
  { type: 'game', game: toWireGame(user.game), at: AT },
  { type: 'profile', profile: toWireProfilePatch(user), changedAt: AT },
  { type: 'goal', dailyGoalSteps: 5000, changedAt: AT },
  { type: 'share', target: 'careManager', agreed: false, changedAt: AT },
];

test('アプリが 作る 登録と 5種類の 変更は、ぜんぶ 通す', () => {
  assert.equal(isRegisterPayload(saved(toRegisterPayload(user))), true);
  for (const b of BODIES) assert.equal(isChangeBody(saved(b)), true, b.type);
  assert.ok(upsertItem([], user.id, BODIES[0]).every(isOutboxItem));
});

test('知らない 項目が 足されていても 通す（あたらしい版の 変更を なくさない）', () => {
  assert.equal(isChangeBody({ ...BODIES[0], extra: 1 }), true);
  assert.equal(isRegisterPayload({ ...toRegisterPayload(user), extra: { a: 1 } }), true);
});

test('中身の こわれた 登録は 除く', () => {
  const ok = toRegisterPayload(user);
  const broken: unknown[] = [
    null,
    {},
    { ...ok, profile: null },
    { ...ok, profile: { ...ok.profile, name: 1 } },
    { ...ok, profile: { ...ok.profile, birthday: '1947/5/3' } },
    { ...ok, profile: { ...ok.profile, gender: 'x' } },
    { ...ok, shares: { facility: share } },
    { ...ok, game: { ...ok.game, seen: null } },
    { ...ok, registeredAt: '' },
  ];
  for (const v of broken) assert.equal(isRegisterPayload(v), false, JSON.stringify(v));
});

test('中身の こわれた 変更だけを 除き、ほかは 残す', () => {
  const list = BODIES.map((body, i) => ({ key: `k${i}`, userId: user.id, body, rev: 1 }));
  const broken: unknown[] = [
    null,
    { ...list[0], body: {} },
    { ...list[0], body: { type: 'day', date: '2026-12-04', steps: '10', at: AT } },
    { ...list[0], body: { type: 'day', date: 'きょう', steps: 10, at: AT } },
    { ...list[1], body: { type: 'game', at: AT } },
    { ...list[2], body: { type: 'profile', profile: { name: 'あ' }, changedAt: AT } },
    { ...list[4], body: { type: 'share', target: 'toString', agreed: true, changedAt: AT } },
    { ...list[0], body: { type: 'constructor' } },
    { ...list[0], rev: null },
  ];
  assert.deepEqual([...broken, ...list].filter(isOutboxItem), list);
});

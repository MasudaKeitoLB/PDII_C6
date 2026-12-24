import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isAdminEntryCode,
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

test('parseAdminUser：正常な利用者データ・欠損・不正日付・不正歩数を正しく扱う', () => {
  const valid = parseAdminUser({
    id: '00000000-0000-4000-a000-000000000001',
    name: '山田 花子',
    kana: 'やまだ はなこ',
    birthday: '1947-05-03',
    gender: 'female',
    heightCm: 152,
    weightKg: 50,
    careLevel: '要支援1',
    dailyGoalSteps: 5000,
    facilityId: 'temari-01',
    careManagerId: 'cm-sato-0412',
    careManagerName: '佐藤 恵子',
    lastSyncAt: '2026-12-11T01:32:00.000Z',
    registeredAt: '2026-12-01T00:00:00.000Z',
    days: {
      '2026-12-11': 3210,
      '2026-12-04': 2790,
      bad_key: 999,
      '2026-12-10': -5,
    },
  });
  assert.ok(valid);
  assert.equal(valid.name, '山田 花子');
  assert.equal(valid.kana, 'やまだ はなこ');
  assert.deepEqual(valid.birthday, { year: 1947, month: 5, day: 3 });
  assert.equal(valid.careLevel, '要支援1');
  assert.equal(valid.careManagerName, '佐藤 恵子');
  assert.equal(valid.letter, null);
  assert.deepEqual(valid.days, { '2026-12-11': 3210, '2026-12-04': 2790 });

  // 存在しない日付（2月30日）や不正性別は拒否
  assert.equal(
    parseAdminUser({
      id: 'u2',
      name: 'テスト',
      birthday: '1950-02-30',
      gender: 'female',
      heightCm: 150,
      weightKg: 50,
      dailyGoalSteps: 3000,
    }),
    null,
  );
  assert.equal(
    parseAdminUser({
      id: 'u3',
      name: 'テスト',
      birthday: '1950-01-01',
      gender: 'other',
      heightCm: 150,
      weightKg: 50,
      dailyGoalSteps: 3000,
    }),
    null,
  );
});

test('parseAdminListReply / parseAdminDetailReply：一覧・詳細レスポンスを変換し不正行のみ除外する', () => {
  const list = parseAdminListReply({
    status: 'ok',
    fetchedAt: '2026-12-11T07:00:00.000Z',
    users: [
      {
        id: 'u1',
        name: '田中 幸子',
        kana: null,
        birthday: '1941-06-02',
        gender: 'female',
        heightCm: 147,
        weightKg: 46,
        careLevel: null,
        dailyGoalSteps: 2500,
        facilityId: 'temari-01',
        careManagerId: null,
        careManagerName: null,
        lastSyncAt: null,
        registeredAt: '2026-12-01T00:00:00.000Z',
        days: {},
      },
      { id: '', name: '壊れた行' },
    ],
  });
  assert.ok(list);
  assert.equal(list.fetchedAt.toISOString(), '2026-12-11T07:00:00.000Z');
  assert.equal(list.users.length, 1);
  assert.equal(list.users[0].name, '田中 幸子');
  assert.equal(list.users[0].lastSyncAt, null);

  assert.equal(parseAdminListReply({ status: 'invalid_token', fetchedAt: '2026-12-11T07:00:00.000Z', users: [] }), null);

  const detail = parseAdminDetailReply({
    status: 'ok',
    fetchedAt: '2026-12-11T07:05:00.000Z',
    user: {
      id: 'u1',
      name: '田中 幸子',
      birthday: '1941-06-02',
      gender: 'female',
      heightCm: 147,
      weightKg: 46,
      dailyGoalSteps: 2500,
      days: { '2026-12-11': 920 },
    },
  });
  assert.ok(detail);
  assert.equal(detail.user.days['2026-12-11'], 920);
  assert.equal(parseAdminDetailReply({ status: 'forbidden' }), null);
});

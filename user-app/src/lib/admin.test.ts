// 管理者画面の 決まり（M-15〜M-19・N-14）の テスト（npm test）。
// 名前で さがす（matchesName）の テストは names.test.ts に ある

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ADMIN_ACCOUNTS,
  ageAndCare,
  canSeeUser,
  careLevelLabel,
  careManagerName,
  checkAdminLogin,
  dayRecords,
  findAdmin,
  sortSummaries,
  summarize,
  visibleUsers,
  type UserSummary,
} from './admin.ts';
import { dayKey } from './dates.ts';
import { newGame } from './game.ts';
import { buildSampleUsers } from './sampleData.ts';
import type { AdminAccount, AppUser } from './types.ts';

const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min);

const STAFF: AdminAccount = { id: 'staff-a', name: '職員', role: 'staff', organization: '施設A', facilityId: 'facility-a' };
const CARE: AdminAccount = { id: 'cm-a', name: '担当', role: 'careManager', organization: 'ケアマネージャー', facilityId: 'facility-a' };

function makeUser(over: Partial<AppUser> = {}, agreed: { facility?: boolean; careManager?: boolean } = {}): AppUser {
  const changedAt = at(2026, 4, 1).toISOString();
  return {
    id: 'u1',
    name: '山田 花子',
    kana: null,
    nickname: 'はなこ',
    birthday: { year: 1947, month: 5, day: 3 },
    letter: 'H',
    gender: 'female',
    heightCm: 152,
    weightKg: 50,
    dailyGoalSteps: 5000,
    careLevel: null,
    facilityId: 'facility-a',
    careManagerId: 'cm-a',
    shares: {
      facility: { agreed: agreed.facility ?? true, changedAt },
      careManager: { agreed: agreed.careManager ?? true, changedAt },
    },
    textSize: 'normal',
    days: {},
    lastSyncAt: null,
    game: newGame(1),
    registeredAt: changedAt,
    sample: false,
    ...over,
  };
}

// ---------- 見られる 利用者（N-14・M-16） ----------

test('visibleUsers：施設の 担当は「自分の 施設」かつ「施設に 見せる」、ケアマネは「担当の 利用者」かつ「ケアマネに 見せる」だけ', () => {
  for (const facilityId of ['facility-a', 'facility-b']) {
    for (const careManagerId of ['cm-a', 'cm-b', null]) {
      for (const facility of [true, false]) {
        for (const careManager of [true, false]) {
          const user = makeUser({ facilityId, careManagerId }, { facility, careManager });
          const label = `施設=${facilityId} 担当=${careManagerId} 施設に見せる=${facility} ケアマネに見せる=${careManager}`;
          const staffSees = facilityId === 'facility-a' && facility;
          const careSees = careManagerId === 'cm-a' && careManager;
          assert.equal(visibleUsers(STAFF, [user]).length, staffSees ? 1 : 0, `職員：${label}`);
          assert.equal(visibleUsers(CARE, [user]).length, careSees ? 1 : 0, `ケアマネ：${label}`);
          assert.equal(canSeeUser(STAFF, user), staffSees, `職員：${label}`);
          assert.equal(canSeeUser(CARE, user), careSees, `ケアマネ：${label}`);
        }
      }
    }
  }
});

test('visibleUsers：片方にだけ 見せる人は、その 相手にだけ 出る', () => {
  const facilityOnly = makeUser({ id: 'f' }, { careManager: false });
  const careOnly = makeUser({ id: 'c' }, { facility: false });
  const nobody = makeUser({ id: 'n' }, { facility: false, careManager: false });
  const users = [facilityOnly, careOnly, nobody];
  assert.deepEqual(visibleUsers(STAFF, users).map((u) => u.id), ['f']);
  assert.deepEqual(visibleUsers(CARE, users).map((u) => u.id), ['c']);
});

// ---------- 管理者の ログイン（M-15・N-13） ----------

test('checkAdminLogin：ID と パスワードが 両方 合えば その アカウント', () => {
  for (const account of ADMIN_ACCOUNTS) {
    assert.equal(checkAdminLogin(account.id, account.password ?? '')?.id, account.id);
  }
});

test('checkAdminLogin：ID は 全角や 前後の 空白が あっても よい。パスワードは そのまま くらべる', () => {
  const [account] = ADMIN_ACCOUNTS;
  const password = account.password ?? '';
  const wide = account.id.replace(/[!-~]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0));
  assert.equal(checkAdminLogin(`  ${wide}　`, password)?.id, account.id);
  assert.equal(checkAdminLogin(account.id, `${password} `), null);
  assert.equal(checkAdminLogin(account.id, password.toUpperCase()), null);
});

test('checkAdminLogin：どちらが まちがっても 同じ 返事（null）', () => {
  const [account] = ADMIN_ACCOUNTS;
  assert.equal(checkAdminLogin(account.id, 'ちがう'), null);
  assert.equal(checkAdminLogin(account.id, ''), null);
  assert.equal(checkAdminLogin('nobody', account.password ?? ''), null);
  assert.equal(checkAdminLogin('', ''), null);
});

test('findAdmin：アカウントの ID で 引く。知らない ID と null は null', () => {
  assert.equal(findAdmin(ADMIN_ACCOUNTS[1].id)?.name, ADMIN_ACCOUNTS[1].name);
  assert.equal(findAdmin('nobody'), null);
  assert.equal(findAdmin(null), null);
});

// ---------- 表示の 言葉 ----------

test('careManagerName：サーバーから 来た 名前が 先。サンプルの 担当は 名前が 出る。わからなければ null', () => {
  assert.equal(careManagerName('cm-sato-0412', '山本 一'), '山本 一');
  assert.equal(careManagerName('cm-sato-0412'), '佐藤 恵子');
  assert.equal(careManagerName('cm-kimura-0207', null), '木村 和也');
  assert.equal(careManagerName('unknown'), null);
  assert.equal(careManagerName(null), null);
});

test('careLevelLabel・ageAndCare：介護レベルの 登録が ない人は「なし」', () => {
  assert.equal(careLevelLabel(makeUser()), 'なし');
  assert.equal(careLevelLabel(makeUser({ careLevel: '要支援1' })), '要支援1');
  assert.equal(ageAndCare(summarize(makeUser({ careLevel: '要介護2' }), at(2026, 5, 3, 9, 0))), '79歳・要介護2');
  assert.equal(ageAndCare(summarize(makeUser(), at(2026, 5, 2, 9, 0))), '78歳・なし');
});

// ---------- まとめ（M-17） ----------

/** 今日（2026-12-25 11:00）の 記録を 受け取った人 */
const NOW = at(2026, 12, 25, 11, 0);
const received = (over: Partial<AppUser> = {}) => makeUser({ lastSyncAt: at(2026, 12, 25, 10, 32).toISOString(), ...over });

test('summarize：今日の 歩数・目標・割合・前週の 同じ曜日との 差・距離・カロリー', () => {
  const s = summarize(received({ days: { '2026-12-25': 3210, '2026-12-24': 9999, '2026-12-18': 2790 } }), NOW);
  assert.equal(s.todaySteps, 3210);
  assert.equal(s.goal, 5000);
  assert.equal(s.ratio, 64);
  assert.equal(s.diffFromLastWeek, 420);
  assert.equal(s.notReceivedToday, false);
  assert.equal(s.lastSyncAt?.getTime(), at(2026, 12, 25, 10, 32).getTime());
  assert.equal(s.distanceKm.toFixed(1), '1.8');
  assert.equal(Math.round(s.kcal), 100);
  assert.equal(s.age, 79);
});

test('summarize：前の週より 少なければ 差は マイナス。前の週が 0歩の 記録なら 差は 今日の 歩数', () => {
  assert.equal(summarize(received({ days: { '2026-12-25': 1840, '2026-12-18': 2210 } }), NOW).diffFromLastWeek, -370);
  assert.equal(summarize(received({ days: { '2026-12-25': 500, '2026-12-18': 0 } }), NOW).diffFromLastWeek, 500);
});

test('summarize：前の週の 記録が なければ 差は 出さない', () => {
  assert.equal(summarize(received({ days: { '2026-12-25': 3210, '2026-12-17': 100, '2026-12-19': 100 } }), NOW).diffFromLastWeek, null);
});

test('summarize：今日 受け取っていなければ「まだ 届いていない」で、差は 出さない（N-19）', () => {
  const days = { '2026-12-25': 3210, '2026-12-18': 2790 };
  for (const lastSyncAt of [null, at(2026, 12, 24, 23, 59).toISOString(), at(2026, 12, 22, 17, 40).toISOString()]) {
    const s = summarize(makeUser({ days, lastSyncAt }), NOW);
    assert.equal(s.notReceivedToday, true, String(lastSyncAt));
    assert.equal(s.diffFromLastWeek, null, String(lastSyncAt));
  }
  // 0時ちょうどは 今日
  assert.equal(summarize(makeUser({ days, lastSyncAt: at(2026, 12, 25, 0, 0).toISOString() }), NOW).notReceivedToday, false);
});

test('summarize：今日の 記録が なければ 0歩。目標が 0でも こわれない', () => {
  const s = summarize(received({ days: {} }), NOW);
  assert.equal(s.todaySteps, 0);
  assert.equal(s.ratio, 0);
  assert.equal(s.distanceKm, 0);
  assert.equal(s.kcal, 0);
  assert.equal(summarize(received({ dailyGoalSteps: 0, days: { '2026-12-25': 100 } }), NOW).ratio, 0);
});

test('summarize：「1週間前」は 月・年・うるう日を またいでも 7日前', () => {
  const cases: [Date, string, string][] = [
    [at(2026, 3, 3, 12), '2026-03-03', '2026-02-24'],
    [at(2024, 3, 5, 12), '2024-03-05', '2024-02-27'],
    [at(2027, 1, 3, 12), '2027-01-03', '2026-12-27'],
    // 夏時間の 切りかえを またぐ（時間帯に よって）
    [at(2026, 3, 11, 0, 30), '2026-03-11', '2026-03-04'],
    [at(2026, 11, 4, 0, 30), '2026-11-04', '2026-10-28'],
  ];
  for (const [now, today, before] of cases) {
    const s = summarize(makeUser({ days: { [today]: 1000, [before]: 400 }, lastSyncAt: now.toISOString() }), now);
    assert.equal(s.diffFromLastWeek, 600, today);
  }
});

test('summarize：Figma の AP-02 の サンプル（差・割合・届いていない人）', () => {
  const list = buildSampleUsers(NOW).map((u) => summarize(u, NOW));
  const by = (id: string) => {
    const found = list.find((s) => s.user.id === id);
    assert.ok(found, id);
    return found;
  };
  assert.equal(by('s-yamada').diffFromLastWeek, 420);
  assert.equal(by('s-yamada').ratio, 64);
  assert.equal(by('s-sasaki').diffFromLastWeek, -370);
  assert.equal(by('s-kato').ratio, 105);
  assert.equal(by('s-yoshida').notReceivedToday, true);
  assert.equal(by('s-tanaka').notReceivedToday, true);
  assert.equal(by('s-tanaka').diffFromLastWeek, null);
  assert.equal(list.filter((s) => s.notReceivedToday).length, 2);
});

// ---------- 並べかえ ----------

const summary = (id: string, over: Partial<AppUser>): UserSummary => summarize(received({ id, ...over }), NOW);
const ids = (list: UserSummary[]) => list.map((s) => s.user.id);

test('sortSummaries：歩数の 少ない順・多い順・目標に 対して 低い順。元の 並びは かえない', () => {
  const list = [
    summary('a', { dailyGoalSteps: 2000, days: { '2026-12-25': 1500 } }), // 75%
    summary('b', { dailyGoalSteps: 8000, days: { '2026-12-25': 4000 } }), // 50%
    summary('c', { dailyGoalSteps: 1000, days: { '2026-12-25': 900 } }), // 90%
  ];
  assert.deepEqual(ids(sortSummaries(list, 'fewest')), ['c', 'a', 'b']);
  assert.deepEqual(ids(sortSummaries(list, 'most')), ['b', 'a', 'c']);
  assert.deepEqual(ids(sortSummaries(list, 'ratio')), ['b', 'a', 'c']);
  assert.deepEqual(ids(list), ['a', 'b', 'c']);
});

test('sortSummaries：名前順は よみがなで。よみがなが ない人は 名前で', () => {
  const sample = buildSampleUsers(NOW).map((u) => summarize(u, NOW));
  assert.deepEqual(
    sortSummaries(sample, 'name').map((s) => s.user.name),
    ['伊藤 正', '加藤 博', '小林 節子', '佐々木 一郎', '鈴木 和子', '高橋 茂', '田中 幸子', '中村 勇', '山口 隆', '山田 花子', '吉田 千代', '渡辺 京子'],
  );
  const mixed = [summary('u', { name: 'うえだ', kana: null }), summary('a', { name: '阿部', kana: 'あべ' }), summary('e', { name: '江口', kana: 'えぐち' })];
  assert.deepEqual(ids(sortSummaries(mixed, 'name')), ['a', 'u', 'e']);
});

// ---------- 日ごとの 記録 ----------

test('dayRecords：今日を ふくむ n日分を 古い日から。記録の ない日は 0', () => {
  const user = makeUser({ days: { '2026-02-28': 4000, '2026-03-02': 3210, '2026-02-20': 999 } });
  const records = dayRecords(user, at(2026, 3, 2, 15, 0), 4);
  assert.deepEqual(records.map((r) => dayKey(r.date)), ['2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02']);
  assert.deepEqual(records.map((r) => r.steps), [0, 4000, 0, 3210]);
  assert.equal(records[3].distanceKm.toFixed(1), '1.8');
  assert.equal(Math.round(records[3].kcal), 100);
  assert.equal(records[0].distanceKm, 0);
  assert.equal(records[0].kcal, 0);
  assert.equal(dayRecords(user, at(2026, 3, 2), 30).length, 30);
});

// 管理者画面（M-15〜M-19）。施設のスタッフと ケアマネージャーは それぞれ専用のアカウントで入る。
// 見られるのは、本人が共有に同意した利用者だけ（N-14）。ケアマネージャーには 担当の利用者だけを出す（M-16）。

import { ADMIN_ENTRY_CODE, isAdminEntryCode, japanDayKey, type AdminServerUser, type DayMetrics } from './adminServer.ts';
import { addDays, ageOn, dayKey, lastDays, startOfDay } from './dates.ts';
import { caloriesKcal, distanceKm } from './health.ts';
import { OTHER_CARE_MANAGER_ID, SAMPLE_CARE_MANAGER_ID, SAMPLE_FACILITY_ID } from './sampleData.ts';
import type { AdminAccount, AppUser } from './types.ts';

export { matchesName } from './names.ts';
export { ADMIN_ENTRY_CODE, isAdminEntryCode };

/** 運営者が発行した アカウント（デモ用。パスワードは確認用パネルに出す） */
export const ADMIN_ACCOUNTS: AdminAccount[] = [
  {
    id: SAMPLE_CARE_MANAGER_ID,
    password: 'hoho-2026',
    name: '佐藤 恵子',
    role: 'careManager',
    organization: 'ケアマネージャー',
    facilityId: SAMPLE_FACILITY_ID,
  },
  {
    id: 'temari-tamura01',
    password: 'hoho-2026',
    name: '田村 美咲',
    role: 'staff',
    organization: 'てまりフィットネス 〇〇店',
    facilityId: SAMPLE_FACILITY_ID,
  },
  {
    id: 'hoho-unei01',
    password: 'hoho-2026',
    name: '中野 誠',
    role: 'operator',
    organization: '歩歩の 運営',
    facilityId: '-',
  },
];

export const ROLE_LABEL: Record<AdminAccount['role'], string> = {
  staff: '施設スタッフ',
  careManager: 'ケアマネージャー',
  operator: '運営者',
};

/** 担当ケアマネージャーの名前（AP-03 の見出しに出す）。サンプルには アカウントのないケアマネージャーもいる */
const CARE_MANAGER_NAMES: Record<string, string> = {
  [SAMPLE_CARE_MANAGER_ID]: '佐藤 恵子',
  [OTHER_CARE_MANAGER_ID]: '木村 和也',
};

export function careManagerName(id: string | null, resolvedName?: string | null): string | null {
  if (resolvedName) return resolvedName;
  return id ? (CARE_MANAGER_NAMES[id] ?? null) : null;
}

export function findAdmin(id: string | null): AdminAccount | null {
  return ADMIN_ACCOUNTS.find((a) => a.id === id) ?? null;
}

/** IDとパスワードが合えば そのアカウント。どちらが合わなかったかは 返さない（N-13） */
export function checkAdminLogin(id: string, password: string): AdminAccount | null {
  const account = ADMIN_ACCOUNTS.find((a) => a.id === id.normalize('NFKC').trim());
  return account && account.password !== undefined && account.password === password ? account : null;
}

/** そのアカウントで 見られる利用者 */
export function visibleUsers(account: AdminAccount, users: AppUser[]): AppUser[] {
  // 運営者は だれの 記録も 見られない（S-14）
  if (account.role === 'operator') return [];
  return users.filter((u) =>
    account.role === 'careManager'
      ? u.careManagerId === account.id && u.shares.careManager.agreed
      : u.facilityId === account.facilityId && u.shares.facility.agreed,
  );
}

export function canSeeUser(account: AdminAccount, user: AppUser): boolean {
  return visibleUsers(account, [user]).length === 1;
}

/**
 * 管理者画面が 見る 利用者。ブラウザの中だけの モードでは AppUser、サーバーのモードでは 個人の情報を へらした 形（M-03）。
 * ちがいは 下の ageOf・metricsOn・goalsOf だけで 吸収し、画面では 気にしなくてよいようにする
 */
export type AdminViewUser = AppUser | AdminServerUser;

const isServerUser = (user: AdminViewUser): user is AdminServerUser => 'metrics' in user;

const ageOf = (user: AdminViewUser, now: Date): number => (isServerUser(user) ? user.age : ageOn(user.birthday, now));

function metricsOn(user: AdminViewUser, key: string): DayMetrics {
  if (isServerUser(user)) return user.metrics[key] ?? { distanceKm: 0, kcal: 0 };
  const steps = user.days[key] ?? 0;
  return { distanceKm: distanceKm(steps, user.heightCm), kcal: caloriesKcal(steps, user.weightKg) };
}

/** その日の 目標（M-09）。残っていない日は undefined */
const goalsOf = (user: AdminViewUser & { dayGoals?: Record<string, number> }): Record<string, number> => user.dayGoals ?? {};

/** 「YYYY-MM-DD」の日の 0時（端末の時刻）。dayKey で もとの 文字に もどる */
function dateFromKey(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export interface UserSummary {
  user: AdminViewUser;
  /** この まとめの「今日」の 0時。日ごとの記録（dayRecords）も この日を もとに 出す */
  today: Date;
  age: number;
  todaySteps: number;
  goal: number;
  /** 目標に対しての割合（％） */
  ratio: number;
  /** 先週の同じ曜日との差（9章 確認4 の案）。今日の記録が届いていないときは null */
  diffFromLastWeek: number | null;
  lastSyncAt: Date | null;
  /** 今日の記録が まだ届いていない */
  notReceivedToday: boolean;
  distanceKm: number;
  kcal: number;
}

/**
 * serverToday：サーバーが 返した「今日」（日本の日付）。わたすと、パソコンの 時間帯の 設定が ちがっても サーバーと 同じ日で 数える（M-09）。
 * わたさないとき（ブラウザの中だけの モード）は、端末の時刻の now の日
 */
export function summarize(user: AdminViewUser, now: Date, serverToday?: string): UserSummary {
  const today = serverToday === undefined ? startOfDay(now) : dateFromKey(serverToday);
  const todayKey = dayKey(today);
  const todaySteps = user.days[todayKey] ?? 0;
  const lastSyncAt = user.lastSyncAt ? new Date(user.lastSyncAt) : null;
  const receivedDay = lastSyncAt && (serverToday === undefined ? dayKey(lastSyncAt) : japanDayKey(lastSyncAt));
  const notReceivedToday = !receivedDay || receivedDay < todayKey;
  const lastWeek = user.days[dayKey(addDays(today, -7))];
  return {
    user,
    today,
    age: ageOf(user, now),
    todaySteps,
    goal: user.dailyGoalSteps,
    ratio: user.dailyGoalSteps > 0 ? Math.round((todaySteps / user.dailyGoalSteps) * 100) : 0,
    diffFromLastWeek: notReceivedToday || lastWeek === undefined ? null : todaySteps - lastWeek,
    lastSyncAt,
    notReceivedToday,
    ...metricsOn(user, todayKey),
  };
}

export type AdminSort = 'fewest' | 'most' | 'name' | 'ratio';

export const SORT_LABEL: Record<AdminSort, string> = {
  fewest: '歩数が少ない順',
  most: '歩数が多い順',
  ratio: '目標に対して低い順',
  name: '名前順',
};

const reading = (s: UserSummary) => s.user.kana ?? s.user.name;

export function sortSummaries(list: UserSummary[], sort: AdminSort): UserSummary[] {
  const sorted = [...list];
  switch (sort) {
    case 'fewest':
      return sorted.sort((a, b) => a.todaySteps - b.todaySteps);
    case 'most':
      return sorted.sort((a, b) => b.todaySteps - a.todaySteps);
    case 'ratio':
      return sorted.sort((a, b) => a.ratio - b.ratio);
    case 'name':
      return sorted.sort((a, b) => reading(a).localeCompare(reading(b), 'ja'));
  }
}

/** 介護レベル（管理者側が登録する案）。登録がない人は「なし」（AP-02 の 加藤 博さん） */
export const careLevelLabel = (user: Pick<AppUser, 'careLevel'>) => user.careLevel ?? 'なし';

/** 年齢・介護レベル の表示 */
export function ageAndCare(s: UserSummary): string {
  return `${s.age}歳・${careLevelLabel(s.user)}`;
}

export interface DayRecord extends DayMetrics {
  date: Date;
  steps: number;
  /** その日の 目標歩数（M-09）。残っていない日は undefined（いまの目標と くらべる） */
  goal?: number;
}

/** 測定結果（AM-03・AP-03）：今日をふくむ n 日分の 日ごとの記録（古い日から） */
export function dayRecords(user: AdminViewUser, today: Date, n: number): DayRecord[] {
  return lastDays(today, n).map((date) => {
    const key = dayKey(date);
    return { date, steps: user.days[key] ?? 0, goal: goalsOf(user)[key], ...metricsOn(user, key) };
  });
}

/**
 * その日の 目標まで あと何歩か（0 なら 達成）。過ぎた日は その日の 目標と くらべる
 * （目標を 上げても、過ぎた日の「達成」が 消えないように。M-09・N-11）。今日は いつも いまの目標と くらべる
 */
export function stepsToGoal(record: DayRecord, summary: Pick<UserSummary, 'today' | 'goal'>): number {
  const isToday = record.date.getTime() === summary.today.getTime();
  return Math.max(0, (isToday ? summary.goal : (record.goal ?? summary.goal)) - record.steps);
}

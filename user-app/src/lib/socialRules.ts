// ともだち（S-03）・いっしょに歩く会（S-04）・ありがとう（S-05）の 決まりと ことば。
// 数と 種類は サーバーの hoho.social_rule と 同じに する（同じかは supabase/tests/social.test.mjs で 確かめる）。
// このファイルは React・保存・通信を 知らない（node --test で そのまま 読む）。

export const SOCIAL_RULES = {
  /** ともだちの 上限 */
  friendsMax: 50,
  /** 1日に 送れる 申しこみ（当たりも はずれも 同じに 数える） */
  requestsPerDay: 10,
  /** 答えを 待つ 申しこみの 上限（相手ごと） */
  requestsWaitingMax: 20,
  /** 申しこみが 残る 日数 */
  requestDays: 14,
  /** ことわったあと、同じ人の 申しこみを 届けない 日数 */
  declineDays: 30,
  /** 1日に 番号を 作りなおせる 回数 */
  renewPerDay: 5,
  thanksPerDay: 10,
  thanksPerPerson: 3,
  thanksClubPerDay: 1,
  thanksKeepDays: 90,
  thanksShow: 30,
  reportsPerDay: 10,
  clubPeopleMax: 20,
  /** 会の 合計を 出す 人数。これより 少ないと、合計から 相手の 歩数が 分かってしまう */
  clubPeopleMin: 3,
  /** 会の 合計を まるめる 歩数 */
  clubRoundSteps: 1000,
  clubLookupPerDay: 20,
  clubJoinPerDay: 5,
  clubCreatePerDay: 3,
  clubListMax: 10,
} as const;

export type SocialRule = keyof typeof SOCIAL_RULES;

// ---------- ともだち番号と 会の番号（9けた＝8けたの 乱数＋たしかめ番号） ----------

export const CODE_LENGTH = 9;
export type CodeKind = 'friend' | 'club';

/** Damm の 表（10×10 を 1つの 文字に したもの）。1けたの まちがいと となりどうしの 入れかわりを すべて 見つける */
export const DAMM = '0317598642709215486342068713591750983426612304597836742095815869720134894536201794386172052581436790';
/** 計算の はじめの 数。種類ごとに かえるので、ともだち番号と 会の番号の 取りちがえも 見つかる */
export const CODE_START: Record<CodeKind, number> = { friend: 0, club: 5 };

export function codeCheck(digits: string, kind: CodeKind): number {
  let v = CODE_START[kind];
  for (const d of digits) v = Number(DAMM[v * 10 + Number(d)]);
  return v;
}

/** 番号の 打ちまちがいを 端末の 中だけで 見つける（サーバーには 聞かない） */
export function codeOk(code: string, kind: CodeKind): boolean {
  return /^\d{9}$/.test(code) && codeCheck(code, kind) === 0;
}

/** 8けたから 番号を 作る（見本と テストで 使う。本物の 番号は サーバーが 作る） */
export function codeFrom(digits8: string, kind: CodeKind): string {
  return digits8 + String(codeCheck(digits8, kind));
}

/** 読みあげやすい 3けたずつ */
export function codeGroups(code: string): string[] {
  return [code.slice(0, 3), code.slice(3, 6), code.slice(6, 9)].filter((g) => g !== '');
}

// ---------- 決まった ことば（自由な 文章は 送れない） ----------

export const THANKS = [
  { id: 'arigatou', text: 'ありがとう' },
  { id: 'otsukare', text: 'おつかれさま' },
  { id: 'ureshii', text: 'うれしいです' },
  { id: 'okagesama', text: 'おかげさまで' },
  { id: 'omedetou', text: 'おめでとう' },
  { id: 'yukkuri', text: 'ゆっくり いきましょう' },
] as const;
export type ThanksKind = (typeof THANKS)[number]['id'];

export const CLUB_NAMES = [
  { id: 'sakura', text: 'さくらの会' },
  { id: 'wakaba', text: 'わかばの会' },
  { id: 'nanohana', text: 'なのはなの会' },
  { id: 'tsubame', text: 'つばめの会' },
  { id: 'hotaru', text: 'ほたるの会' },
  { id: 'asagao', text: 'あさがおの会' },
  { id: 'himawari', text: 'ひまわりの会' },
  { id: 'suzukaze', text: 'すずかぜの会' },
  { id: 'momiji', text: 'もみじの会' },
  { id: 'inaho', text: 'いなほの会' },
  { id: 'yukiakari', text: 'ゆきあかりの会' },
  { id: 'komorebi', text: 'こもれびの会' },
] as const;
export type ClubName = (typeof CLUB_NAMES)[number]['id'];

/** てまり 1つに いる 歩数 */
export const CLUB_GOALS = [
  { steps: 50_000, text: '小さな てまり', note: '5万歩で 1つ' },
  { steps: 150_000, text: '中くらいの てまり', note: '15万歩で 1つ' },
  { steps: 300_000, text: '大きな てまり', note: '30万歩で 1つ' },
] as const;
export type ClubGoal = (typeof CLUB_GOALS)[number]['steps'];

export const REPORT_REASONS = [
  { id: 'name', text: '呼び名が いや' },
  { id: 'often', text: '何度も 送ってくる' },
  { id: 'stranger', text: '知らない人' },
  { id: 'pretend', text: 'ほかの人の ふりを している' },
  { id: 'other', text: 'そのほか' },
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number]['id'];

export const thanksText = (kind: ThanksKind): string => THANKS.find((t) => t.id === kind)!.text;
export const clubNameText = (name: ClubName): string => CLUB_NAMES.find((n) => n.id === name)!.text;

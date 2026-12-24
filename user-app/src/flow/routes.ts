// 画面の一覧と順番。URL の # に画面の名前が入るので、確認したい画面へ直接とべる。

export type RouteId =
  // 2 はじめての設定
  | 'start' // U-00 はじめの画面
  | 'register-name' // U-01
  | 'register-birthday' // U-02
  | 'register-letter' // U-02b 合言葉の文字（L-03 を使うときだけ）
  | 'register-nickname' // U-03
  | 'register-gender' // U-04
  | 'register-height' // U-05
  | 'register-weight' // U-06
  | 'register-goal' // U-07
  | 'register-share' // U-08
  | 'register-permission' // U-09
  | 'register-ready' // U-10
  // 3 ログイン
  | 'login-name' // L-01
  | 'login-birthday' // L-02
  | 'login-letter' // L-03
  // 4 ホームと冒険（H-02 歩きスマホ防止は 画面に重ねて出す）
  | 'home' // H-01・H-01b
  | 'adventure-result' // H-03
  | 'level-up' // H-04
  // 5 記録
  | 'records' // R-01
  | 'records-month' // R-02
  // 6 わたし
  | 'me' // M-01
  | 'me-text-size' // M-02
  | 'me-share' // M-03
  | 'me-share-stop' // M-04
  | 'me-goal' // 目標歩数の変更（U-07 と同じ画面）
  | 'me-profile' // お名前・身長・体重
  | 'me-profile-name'
  | 'me-profile-nickname'
  | 'me-profile-height'
  | 'me-profile-weight'
  // サブMVP（RDD 10章）
  | 'treasure' // T-01 たから
  | 'treasure-gacha' // T-02 ガチャ（S-07）
  | 'treasure-dress' // T-03 着がえ（S-09）
  | 'treasure-zukan' // T-04 図鑑（S-16）
  | 'treasure-coupons' // T-05 お店の 特典（S-11）
  | 'together' // G-01 みんな
  | 'together-quests' // G-02 季節の おだい（S-02）
  | 'together-friends' // G-03 ともだち（S-03）
  | 'together-community' // G-04 いっしょに 歩く会（S-04）
  | 'together-thanks' // G-05 ありがとう（S-05）
  | 'records-stamps' // R-03 毎日の スタンプ（S-15）
  | 'records-titles' // R-04 称号（S-17）
  | 'records-walktest' // R-05 歩く力の 記録（S-13）
  | 'me-notices' // M-07 お知らせの 設定（S-12）
  | 'tutorial' // H-05 使い方（S-01）
  // 7 管理者画面：スマホ版
  | 'admin-login' // AM-01
  | 'admin-list' // AM-02
  | 'admin-user' // AM-03
  // 8 管理者画面：PC版
  | 'admin-pc-login' // AP-01
  | 'admin-pc-list' // AP-02
  | 'admin-pc-user' // AP-03
  | 'admin-pc-contents' // AP-04 お知らせ・特典の 登録（S-14）
  | 'admin-pc-walktest' // AP-05 歩く力の 記録の 入力（S-13）
  // 試作の確認（チーム用。利用者の画面からは 入口を出さない：N-06）
  | 'check-steps'; // C-01 歩数の精度（N-17・15章）

export type RouteGroup = 'register' | 'login' | 'app' | 'admin' | 'admin-pc' | 'check';

export interface RouteInfo {
  id: RouteId;
  code: string;
  name: string;
  group: RouteGroup;
}

export const ALL_ROUTES: RouteInfo[] = [
  { id: 'start', code: 'U-00', name: 'はじめの画面', group: 'register' },
  { id: 'register-name', code: 'U-01', name: '登録① お名前', group: 'register' },
  { id: 'register-birthday', code: 'U-02', name: '登録② 誕生日', group: 'register' },
  { id: 'register-letter', code: 'U-02b', name: '登録 合言葉の文字', group: 'register' },
  { id: 'register-nickname', code: 'U-03', name: '登録③ 呼び名', group: 'register' },
  { id: 'register-gender', code: 'U-04', name: '登録④ 性別', group: 'register' },
  { id: 'register-height', code: 'U-05', name: '登録⑤ 身長', group: 'register' },
  { id: 'register-weight', code: 'U-06', name: '登録⑥ 体重', group: 'register' },
  { id: 'register-goal', code: 'U-07', name: '登録⑦ 1日の目標歩数', group: 'register' },
  { id: 'register-share', code: 'U-08', name: '登録⑧ 記録を見せる', group: 'register' },
  { id: 'register-permission', code: 'U-09', name: '登録⑨ スマホの許可', group: 'register' },
  { id: 'register-ready', code: 'U-10', name: '準備ができました', group: 'register' },
  { id: 'login-name', code: 'L-01', name: 'ログイン① お名前', group: 'login' },
  { id: 'login-birthday', code: 'L-02', name: 'ログイン② 誕生日', group: 'login' },
  { id: 'login-letter', code: 'L-03', name: 'ログイン③ 合言葉の文字', group: 'login' },
  { id: 'home', code: 'H-01', name: 'ホーム（冒険）', group: 'app' },
  { id: 'adventure-result', code: 'H-03', name: '冒険の成果', group: 'app' },
  { id: 'level-up', code: 'H-04', name: 'レベルアップ', group: 'app' },
  { id: 'records', code: 'R-01', name: '記録（1週間）', group: 'app' },
  { id: 'records-month', code: 'R-02', name: '記録（1か月）', group: 'app' },
  { id: 'me', code: 'M-01', name: 'わたし', group: 'app' },
  { id: 'me-text-size', code: 'M-02', name: '文字の大きさ', group: 'app' },
  { id: 'me-share', code: 'M-03', name: '記録を見せる相手', group: 'app' },
  { id: 'me-share-stop', code: 'M-04', name: '見せるのをやめる確認', group: 'app' },
  { id: 'me-goal', code: 'M-05', name: '1日の目標歩数を変える', group: 'app' },
  { id: 'me-profile', code: 'M-06', name: 'お名前・身長・体重', group: 'app' },
  { id: 'me-profile-name', code: 'M-06a', name: 'お名前を変える', group: 'app' },
  { id: 'me-profile-nickname', code: 'M-06b', name: '呼び名を変える', group: 'app' },
  { id: 'me-profile-height', code: 'M-06c', name: '身長を変える', group: 'app' },
  { id: 'me-profile-weight', code: 'M-06d', name: '体重を変える', group: 'app' },
  { id: 'treasure', code: 'T-01', name: 'たから', group: 'app' },
  { id: 'treasure-gacha', code: 'T-02', name: 'ガチャ（S-07）', group: 'app' },
  { id: 'treasure-dress', code: 'T-03', name: '着がえ（S-09）', group: 'app' },
  { id: 'treasure-zukan', code: 'T-04', name: '図鑑（S-16）', group: 'app' },
  { id: 'treasure-coupons', code: 'T-05', name: 'お店の 特典（S-11）', group: 'app' },
  { id: 'together', code: 'G-01', name: 'みんな', group: 'app' },
  { id: 'together-quests', code: 'G-02', name: '季節の おだい（S-02）', group: 'app' },
  { id: 'together-friends', code: 'G-03', name: 'ともだち（S-03）', group: 'app' },
  { id: 'together-community', code: 'G-04', name: 'いっしょに 歩く会（S-04）', group: 'app' },
  { id: 'together-thanks', code: 'G-05', name: 'ありがとう（S-05）', group: 'app' },
  { id: 'records-stamps', code: 'R-03', name: '毎日の スタンプ（S-15）', group: 'app' },
  { id: 'records-titles', code: 'R-04', name: '称号（S-17）', group: 'app' },
  { id: 'records-walktest', code: 'R-05', name: '歩く力の 記録（S-13）', group: 'app' },
  { id: 'me-notices', code: 'M-07', name: 'お知らせの 設定（S-12）', group: 'app' },
  { id: 'tutorial', code: 'H-05', name: '使い方（S-01）', group: 'app' },
  { id: 'admin-login', code: 'AM-01', name: '管理者ログイン（スマホ）', group: 'admin' },
  { id: 'admin-list', code: 'AM-02', name: '利用者の一覧（スマホ）', group: 'admin' },
  { id: 'admin-user', code: 'AM-03', name: '測定結果（スマホ）', group: 'admin' },
  { id: 'admin-pc-login', code: 'AP-01', name: '管理者ログイン（PC）', group: 'admin-pc' },
  { id: 'admin-pc-list', code: 'AP-02', name: '利用者の一覧（PC）', group: 'admin-pc' },
  { id: 'admin-pc-user', code: 'AP-03', name: '測定結果（PC）', group: 'admin-pc' },
  { id: 'admin-pc-contents', code: 'AP-04', name: 'お知らせ・特典の 登録（S-14）', group: 'admin-pc' },
  { id: 'admin-pc-walktest', code: 'AP-05', name: '歩く力の 記録の 入力（S-13）', group: 'admin-pc' },
  { id: 'check-steps', code: 'C-01', name: '歩数の精度を確かめる（チーム用）', group: 'check' },
];

export function routeInfo(id: RouteId): RouteInfo {
  return ALL_ROUTES.find((r) => r.id === id)!;
}

export function isRouteId(value: string): value is RouteId {
  return ALL_ROUTES.some((r) => r.id === value);
}

/** 進み具合を出す 登録の手順（U-09・U-10 は数えない） */
export function registerSteps(useLoginLetter: boolean): RouteId[] {
  return [
    'register-name',
    'register-birthday',
    ...(useLoginLetter ? (['register-letter'] as const) : []),
    'register-nickname',
    'register-gender',
    'register-height',
    'register-weight',
    'register-goal',
    'register-share',
  ];
}

export function loginSteps(useLoginLetter: boolean): RouteId[] {
  return ['login-name', 'login-birthday', ...(useLoginLetter ? (['login-letter'] as const) : [])];
}

/**
 * 下のタブ（MVPの3つに、サブMVPの「たから」「みんな」を 足した5つ）。
 * 名前は ふだんの言葉で 3文字まで（せまい画面の「とても大きい」文字でも 入るように）
 */
export type TabId = 'adventure' | 'treasure' | 'together' | 'records' | 'me';

export function tabOf(route: RouteId): TabId | null {
  if (route === 'home') return 'adventure';
  if (route === 'records' || route === 'records-month') return 'records';
  if (route === 'me') return 'me';
  if (route === 'treasure' || route === 'together') return route;
  return null;
}

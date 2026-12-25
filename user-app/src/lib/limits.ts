// 画面で 入れられる 文字数と 数の範囲。1か所に まとめ、登録・ログイン・変更で 同じ数を 使う（L-02）。
// サーバーの 決まり（supabase/migrations の check）の 中に おさめる。limits.test.ts で 照らし合わせる。

/** お名前。サーバーと 同じ 40文字まで（ログインで 途中で 切れると 入れなくなる） */
export const NAME_MAX_LENGTH = 40;
/** 呼び名。主人公の 名札に おさまる 長さ（サーバーは 20文字まで） */
export const NICKNAME_MAX_LENGTH = 10;

export const HEIGHT_MIN_CM = 100;
export const HEIGHT_MAX_CM = 220;
export const WEIGHT_MIN_KG = 25;
export const WEIGHT_MAX_KG = 150;

/** 1日の目標歩数。500歩ずつ変えられる（U-07 注記） */
export const GOAL_STEP = 500;
export const GOAL_MIN = 1000;
export const GOAL_MAX = 20000;

// 新しい版に 切りかえて 読みなおしてよい ときか（M-08）。
// 読みなおすと 画面の上の 打ちかけの 入力は 消えるので、「開いた（もどってきた）ばかりで、まだ さわっていない、
// 見るだけの画面」の ときに 限る。それ以外は 待って、次に アプリを 開いたときに 切りかえる。
// ブラウザにも React にも 頼らないので、node --test で そのまま確かめられる。

/** 開いてから（もどってきてから）これ以内なら、読みなおしても びっくりしない */
export const FRESH_MS = 10_000;
/** これより長く 見ていなければ、もどってきたときを「開いたばかり」と 同じに 扱う */
export const AWAY_MS = 30 * 60_000;

/** 打ちかけの 入力や 一度だけ出る 知らせが ない画面。空は はじめの画面か ホーム */
const SAFE_SCREENS = new Set(['', 'start', 'home', 'records', 'records-month', 'me']);

export interface UpdateMoment {
  /** いまの URL の # から後ろ */
  hash: string;
  /** 開いてから（もどってから） 画面を さわったか */
  touched: boolean;
  /** 歩いていて 画面を とめているか（歩きスマホ防止） */
  locked: boolean;
  /** 開いてから（もどってから）の 時間 */
  freshForMs: number;
}

export function canApplyUpdate({ hash, touched, locked, freshForMs }: UpdateMoment): boolean {
  return !touched && !locked && freshForMs <= FRESH_MS && SAFE_SCREENS.has(hash.replace(/^#/, ''));
}

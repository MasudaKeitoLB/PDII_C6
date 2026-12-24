// 称号（S-17）の 表。体の弱い人でも 手が届く ものから ならべる。いちばん はじめは 歩いた その日に もらえる。
// もらえるかは lib/titles.ts が 記録から 計算する。数は「案」。チームで 変えるときは この表だけ 直す。
// id は もらった 記録に 残るので、あとから 変えない。つづけて 歩くことは 条件に しない（N-11）。

/** 称号の 条件 */
export type TitleRule =
  /** min歩 以上 歩いた日が days日（min が 無ければ「歩いた日」） */
  | { kind: 'days'; days: number; min?: number }
  /** 今までの 歩数の 合計 */
  | { kind: 'total'; steps: number }
  /** 休んだ あとに また 歩いた 回数（なじませの日を ほめる） */
  | { kind: 'rested'; times: number }
  /** 会った 敵の 種類 */
  | { kind: 'met'; kinds: number }
  /** 会った レアの 種類 */
  | { kind: 'rare'; kinds: number }
  /** 歩きおえた 道の 数（道の ボスを たおした 数） */
  | { kind: 'roads'; roads: number }
  /** 目標を 達成した日（毎日の スタンプ S-15 の 数） */
  | { kind: 'stamps'; stamps: number };

export interface TitleDef {
  id: string;
  name: string;
  /** どうすると もらえるか */
  how: string;
  rule: TitleRule;
  /** いっしょに もらえる もの（data/items.ts の id）。節目の 称号だけ */
  item?: string;
}

export const TITLES: readonly TitleDef[] = [
  { id: 'ippo', name: 'はじめの 一歩', how: 'はじめて 歩いた日', rule: { kind: 'days', days: 1, min: 1 } },
  { id: 'mikka', name: '三日の 糸', how: '歩いた日が 3日', rule: { kind: 'days', days: 3 } },
  { id: 'yasumi', name: 'お休み 上手', how: '休んだ あとに、また 歩いた', rule: { kind: 'rested', times: 1 } },
  { id: 'nanoka', name: '七日の 糸', how: '歩いた日が 7日', rule: { kind: 'days', days: 7 } },
  { id: 'goaisatsu', name: 'ごあいさつ', how: '敵 5しゅるいに 会った', rule: { kind: 'met', kinds: 5 } },
  { id: 'senpo', name: '千歩の 日', how: '1日に 1,000歩を 1日', rule: { kind: 'days', days: 1, min: 1000 } },
  { id: 'ichiman', name: '一万歩ぶんの 糸', how: '合わせて 1万歩', rule: { kind: 'total', steps: 10_000 } },
  { id: 'nishukan', name: '十四日の 糸', how: '歩いた日が 14日', rule: { kind: 'days', days: 14 } },
  { id: 'kaomishiri', name: '里の 顔なじみ', how: '敵 12しゅるいに 会った', rule: { kind: 'met', kinds: 12 } },
  { id: 'senpo-10', name: '千歩の たつじん', how: '1日に 1,000歩を 10日', rule: { kind: 'days', days: 10, min: 1000 } },
  { id: 'stamp-5', name: '目標の しるし', how: '目標を 達成した日が 5日', rule: { kind: 'stamps', stamps: 5 } },
  { id: 'hitotsuki', name: 'ひと月の 糸', how: '歩いた日が 30日', rule: { kind: 'days', days: 30 }, item: 'hat-hanagasa' },
  { id: 'goman', name: '五万歩ぶんの 糸', how: '合わせて 5万歩', rule: { kind: 'total', steps: 50_000 } },
  { id: 'yasumi-10', name: 'なじませ 名人', how: '休んだ あとに、また 歩いたのが 10回', rule: { kind: 'rested', times: 10 }, item: 'cloth-haori' },
  { id: 'sanzen-10', name: '三千歩の たつじん', how: '1日に 3,000歩を 10日', rule: { kind: 'days', days: 10, min: 3000 } },
  { id: 'michi-1', name: '花あかりの まきて', how: '一の道を 歩きおえた', rule: { kind: 'roads', roads: 1 } },
  { id: 'stamp-30', name: '目標 名人', how: '目標を 達成した日が 30日', rule: { kind: 'stamps', stamps: 30 } },
  { id: 'hyakunichi', name: '百日の 糸', how: '歩いた日が 100日', rule: { kind: 'days', days: 100 }, item: 'cloth-chanchanko' },
  { id: 'gosen-10', name: '五千歩の たつじん', how: '1日に 5,000歩を 10日', rule: { kind: 'days', days: 10, min: 5000 } },
  { id: 'engimono', name: 'えんぎもの びより', how: 'レアの 敵に 会った', rule: { kind: 'rare', kinds: 1 } },
  { id: 'nijuman', name: '二十万歩ぶんの 糸', how: '合わせて 20万歩', rule: { kind: 'total', steps: 200_000 } },
  { id: 'michi-3', name: '三つの 道の まきて', how: '三の道まで 歩きおえた', rule: { kind: 'roads', roads: 3 }, item: 'tool-chochin' },
  { id: 'ichiman-1', name: '一万歩の 日', how: '1日に 1万歩を 1日', rule: { kind: 'days', days: 1, min: 10_000 } },
  { id: 'gojuman', name: '五十万歩ぶんの 糸', how: '合わせて 50万歩', rule: { kind: 'total', steps: 500_000 } },
  { id: 'ichinen', name: '三百日の 糸', how: '歩いた日が 300日', rule: { kind: 'days', days: 300 } },
  { id: 'ichiman-10', name: '一万歩の たつじん', how: '1日に 1万歩を 10日', rule: { kind: 'days', days: 10, min: 10_000 } },
  { id: 'michi-7', name: '七色の まきて', how: '七つの 道を 歩きおえた', rule: { kind: 'roads', roads: 7 } },
  { id: 'hyakuman', name: '百万歩ぶんの 糸', how: '合わせて 100万歩', rule: { kind: 'total', steps: 1_000_000 } },
];

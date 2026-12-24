// ホームの 場面を どこまで つめるか（スマホの ブラウザは 上下の帯の分 画面が 短い）。
// いちばん 大事な「今日の目標まで あと 何歩」の 台が、スクロールしなくても 見えるように する。
// このファイルは 単体テスト（node --test）で そのまま動かすので、React・絵を 入れない。

import type { TextSize } from './types';

/** full：デザインどおり／crop：上の 空だけ 切る／tight：空を 切り、絵を 上げ、台の 余白も つめる */
export type HomeFit = 'full' | 'crop' | 'tight';

/** 場面の デザインの はば */
export const SCENE_WIDTH = 393;
/** 上の 空。デザインの 枠の 時計の 場所なので、スマホでは 切ってよい（まど・札は y=61 から） */
export const SKY_CROP = 50;
/** 場面の 高さ（デザインの px）。tight は 絵を 30px 上げて まども 上げる（とても大きい は もとから この形） */
const FULL_HEIGHT: Record<TextSize, number> = { normal: 436, large: 441, xlarge: 404 };
const TIGHT_HEIGHT: Record<TextSize, number> = { normal: 394, large: 399, xlarge: 404 };
/** 今日の歩数の 台の 高さ（つめない とき）と、場面との すきま */
const CARD_HEIGHT: Record<TextSize, number> = { normal: 274, large: 312, xlarge: 306 };
const CARD_GAP = 14;
/** 下の タブの 高さ */
const TAB_HEIGHT = 87;

export function homeSceneHeight(fit: HomeFit, textSize: TextSize): number {
  return (fit === 'tight' ? TIGHT_HEIGHT : FULL_HEIGHT)[textSize];
}

/** スマホの 画面の 大きさ（px）と 文字の 大きさから 決める */
export function homeFit(width: number, height: number, textSize: TextSize): HomeFit {
  const room = height - TAB_HEIGHT - CARD_GAP - CARD_HEIGHT[textSize];
  const shown = (sceneHeight: number) => (sceneHeight * width) / SCENE_WIDTH;
  if (shown(FULL_HEIGHT[textSize]) <= room) return 'full';
  if (shown(FULL_HEIGHT[textSize] - SKY_CROP) <= room) return 'crop';
  return 'tight';
}

/** 数字の はば（文字の大きさの 何倍か）。BIZ UDPゴシックの 太字を 測った 値（数字 0.76・区切りの「,」0.33）に 少し 余裕を 足す */
export function numberEm(text: string): number {
  return [...text].reduce((sum, ch) => sum + (ch === ',' ? 0.35 : 0.77), 0);
}
